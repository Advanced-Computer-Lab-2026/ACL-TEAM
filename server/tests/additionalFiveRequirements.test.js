const request = require('supertest');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-additional-5';

const app = require('../src/app');
const User = require('../src/models/User');
const LoginActivity = require('../src/models/LoginActivity');
const GraduationPlan = require('../src/models/GraduationPlan');
const AdvisingScheduleDraft = require('../src/models/AdvisingScheduleDraft');
const Course = require('../src/models/Course');
const CourseRegistration = require('../src/models/CourseRegistration');
const Term = require('../src/models/Term');
const WorkflowAction = require('../src/models/WorkflowAction');
const SlotChangeRequest = require('../src/models/SlotChangeRequest');
const MandatoryCourseRemovalRequest = require('../src/models/MandatoryCourseRemovalRequest');
const ExitExamRequest = require('../src/models/ExitExamRequest');
const ExitExamDecision = require('../src/models/ExitExamDecision');
const ScheduleSwapRequest = require('../src/models/ScheduleSwapRequest');
const ExtraHoursRequest = require('../src/models/ExtraHoursRequest');
const ROLES = require('../src/constants/roles');

const ADMIN_ID = '507f191e810c19729de86201';
const COORD_ID = '507f191e810c19729de86202';
const ADVISOR_ID = '507f191e810c19729de86203';
const ADVISING_ID = '507f191e810c19729de86204';
const NORMAL_ID = '507f191e810c19729de86205';

const query = (result) => ({
  select: jest.fn().mockReturnThis(),
  populate: jest.fn().mockReturnThis(),
  sort: jest.fn().mockReturnThis(),
  limit: jest.fn().mockReturnThis(),
  lean: jest.fn().mockResolvedValue(result),
  then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
});

const usersById = {
  [ADMIN_ID]: { _id: ADMIN_ID, fullName: 'Admin User', email: 'admin@guc.edu.eg', role: ROLES.ADMINISTRATOR, isActive: true, tokenVersion: 0 },
  [COORD_ID]: { _id: COORD_ID, fullName: 'Coordinator User', email: 'coordinator@guc.edu.eg', role: ROLES.COORDINATOR, isActive: true, tokenVersion: 0 },
  [ADVISOR_ID]: { _id: ADVISOR_ID, fullName: 'Dr. Laila Mansour', email: 'laila.mansour@guc.edu.eg', role: ROLES.ADVISOR, isActive: true, tokenVersion: 0 },
  [ADVISING_ID]: {
    _id: ADVISING_ID, fullName: 'Omar Hassan', studentId: '64-20001', email: 'omar.hassan@student.guc.edu.eg',
    role: ROLES.ADVISING_STUDENT, faculty: 'MET', major: 'CS', currentSemester: 5, gpa: 4.1,
    academicStanding: 'Probation', advisor: ADVISOR_ID, isActive: true, tokenVersion: 0,
  },
  [NORMAL_ID]: {
    _id: NORMAL_ID, fullName: 'Rana Khaled', studentId: '64-30001', email: 'rana.khaled@student.guc.edu.eg',
    role: ROLES.NORMAL_STUDENT, faculty: 'MET', major: 'CS', currentSemester: 3, gpa: 1.5,
    academicStanding: 'Good Standing', isActive: true, tokenVersion: 0,
  },
};

const tokenFor = (id) => `Bearer ${jwt.sign({ id }, process.env.JWT_SECRET)}`;

beforeEach(() => {
  jest.restoreAllMocks();
  jest.spyOn(User, 'findById').mockImplementation((id) => query(usersById[String(id)] || null));
});

function mockPendingWorkCollections({ students = [], drafts = [], slots = [] } = {}) {
  jest.spyOn(User, 'find').mockImplementation(() => query(students));
  jest.spyOn(AdvisingScheduleDraft, 'find').mockImplementation(() => query(drafts));
  jest.spyOn(WorkflowAction, 'find').mockImplementation(() => query([]));
  jest.spyOn(SlotChangeRequest, 'find').mockImplementation(() => query(slots));
  jest.spyOn(MandatoryCourseRemovalRequest, 'find').mockImplementation(() => query([]));
  jest.spyOn(ExitExamRequest, 'find').mockImplementation(() => query([]));
  jest.spyOn(GraduationPlan, 'find').mockImplementation(() => query([]));
  jest.spyOn(CourseRegistration, 'find').mockImplementation(() => query([]));
  jest.spyOn(ScheduleSwapRequest, 'find').mockImplementation(() => query([]));
  jest.spyOn(ExtraHoursRequest, 'find').mockImplementation(() => query([]));
  jest.spyOn(Term, 'find').mockImplementation(() => query([
    { _id: 't1', name: 'Winter', academicYear: '2026/2027', termStart: new Date('2026-09-01'), termEnd: new Date('2027-01-31') },
  ]));
}

describe('5 Additional Website Requirements', () => {
  describe('Req 2: Advisor assigned students summary', () => {
    it('returns assigned students with academic standing, current semester, GPA, and pending advising tasks', async () => {
      mockPendingWorkCollections({
        students: [usersById[ADVISING_ID]],
        drafts: [{ student: ADVISING_ID, status: 'Draft' }],
        slots: [{ _id: 'sl1', student: ADVISING_ID, status: 'Pending', courseCode: 'CSEN 501', slotType: 'Tutorial', toGroupNumber: 2 }],
      });

      const res = await request(app)
        .get('/api/advisor-students/summary')
        .set('Authorization', tokenFor(ADVISOR_ID));

      expect(res.statusCode).toBe(200);
      expect(res.body.summary).toMatchObject({
        totalAssigned: 1,
        onProbation: 1,
        withPendingTasks: 1,
        totalPendingTasks: 1,
      });
      expect(res.body.students[0]).toMatchObject({
        fullName: 'Omar Hassan',
        studentId: '64-20001',
        academicStanding: 'Probation',
        currentSemester: 5,
        gpa: 4.1,
        pendingTaskCount: 1,
      });
      expect(res.body.students[0].pendingTasks[0]).toMatchObject({
        type: 'slot_change',
        status: 'Pending',
      });
    });

    it('restricts the summary endpoint to Advisors', async () => {
      const res = await request(app)
        .get('/api/advisor-students/summary')
        .set('Authorization', tokenFor(ADVISING_ID));
      expect(res.statusCode).toBe(403);
    });
  });

  describe('Req 3: Coordinator / Administrator system-wide workflow status report', () => {
    it('returns workflow status counts and filters by semester and studentType for both Coordinator and Administrator', async () => {
      mockPendingWorkCollections({
        students: [usersById[ADVISING_ID], usersById[NORMAL_ID]],
        drafts: [{ student: ADVISING_ID, status: 'Processed' }],
      });

      const allRes = await request(app)
        .get('/api/pending-work/workflow-report')
        .set('Authorization', tokenFor(COORD_ID));

      expect(allRes.statusCode).toBe(200);
      expect(allRes.body.summary.totalStudents).toBe(2);
      expect(allRes.body.filterOptions.semesters).toEqual([3, 5]);

      const filteredRes = await request(app)
        .get('/api/pending-work/workflow-report?semester=5&studentType=Advising%20Student')
        .set('Authorization', tokenFor(ADMIN_ID));

      expect(filteredRes.statusCode).toBe(200);
      expect(filteredRes.body.summary).toMatchObject({
        totalStudents: 1,
        advisingStudents: 1,
        normalStudents: 0,
      });
      expect(filteredRes.body.rows).toEqual([
        expect.objectContaining({ status: 'Processed', count: 1, percentage: 100 }),
      ]);
    });

    it('rejects invalid filters and unauthorized roles', async () => {
      const badSem = await request(app)
        .get('/api/pending-work/workflow-report?semester=99')
        .set('Authorization', tokenFor(ADMIN_ID));
      expect(badSem.statusCode).toBe(400);

      const forbidden = await request(app)
        .get('/api/pending-work/workflow-report')
        .set('Authorization', tokenFor(ADVISOR_ID));
      expect(forbidden.statusCode).toBe(403);
    });
  });

  describe('Req 4: Advising Student study plan vs. proposed graduation plan comparison', () => {
    it('highlights added, removed, and remaining courses', async () => {
      jest.spyOn(Term, 'findOne').mockImplementation(() => query({ _id: 'tcur', name: 'Winter', academicYear: '2026/2027', termStart: new Date('2026-09-01'), termEnd: new Date('2027-01-31') }));
      jest.spyOn(MandatoryCourseRemovalRequest, 'find').mockImplementation(() => query([]));
      jest.spyOn(ExitExamDecision, 'findOne').mockImplementation(() => query(null));
      jest.spyOn(CourseRegistration, 'find').mockImplementation(() => query([
        {
          student: ADVISING_ID,
          term: { _id: 'tcur', name: 'Winter', academicYear: '2026/2027', termStart: new Date('2026-09-01') },
          offering: { course: { _id: 'c1', code: 'CSEN 501', name: 'Databases', creditHours: 4, type: 'core' } },
        },
      ]));
      jest.spyOn(Course, 'find').mockImplementation(() => query([
        { _id: 'c1', code: 'CSEN 501', name: 'Databases', creditHours: 4, type: 'core', faculty: 'MET', majors: ['CS'], recommendedSemester: 5 },
        { _id: 'c2', code: 'CSEN 601', name: 'Computer Graphics', creditHours: 4, type: 'core', faculty: 'MET', majors: ['CS'], recommendedSemester: 6 },
        { _id: 'c3', code: 'EDPT 201', name: 'Engineering Drawing', creditHours: 2, type: 'core', faculty: 'MET', majors: ['CS'], recommendedSemester: 2 },
        { _id: 'c4', code: 'CSEN 701', name: 'Embedded Systems', creditHours: 4, type: 'core', faculty: 'MET', majors: ['CS'], recommendedSemester: 7 },
      ]));
      jest.spyOn(AdvisingScheduleDraft, 'findOne').mockImplementation(() => query({
        student: ADVISING_ID,
        status: 'Draft',
        courses: [{ courseCode: 'CSEN 501', courseName: 'Databases', creditHours: 4 }],
      }));
      jest.spyOn(GraduationPlan, 'findOne').mockImplementation(() => query({
        student: ADVISING_ID,
        status: 'Accepted',
        exitExamSubstitution: { courseCode: 'EDPT 201', decision: 'Approved' },
        terms: [
          {
            name: 'Spring',
            academicYear: '2026/2027',
            courses: [{ code: 'CSEN 601', name: 'Computer Graphics', creditHours: 4 }],
          },
        ],
        unassignedCourses: [{ code: 'CSEN 701', name: 'Embedded Systems', creditHours: 4, reason: 'Offered in Winter only' }],
      }));

      const res = await request(app)
        .get('/api/graduation-plans/me/comparison')
        .set('Authorization', tokenFor(ADVISING_ID));

      expect(res.statusCode).toBe(200);
      expect(res.body.hasPlan).toBe(true);
      expect(res.body.addedCourses.map((c) => c.code)).toEqual(['CSEN 601']);
      expect(res.body.removedCourses.map((c) => c.code)).toEqual(expect.arrayContaining(['CSEN 501', 'EDPT 201']));
      expect(res.body.remainingCourses.map((c) => c.code)).toEqual(expect.arrayContaining(['CSEN 601', 'CSEN 701']));
    });

    it('restricts study plan comparison to Advising Students', async () => {
      const res = await request(app)
        .get('/api/graduation-plans/me/comparison')
        .set('Authorization', tokenFor(NORMAL_ID));
      expect(res.statusCode).toBe(403);
    });
  });

  describe('Req 5: Administrator user login activity record', () => {
    it('records successful and unsuccessful login attempts and lets Administrators view and filter them', async () => {
      const createSpy = jest.spyOn(LoginActivity, 'create').mockResolvedValue({});

      // Unsuccessful login (user not found)
      jest.spyOn(User, 'findOne').mockImplementation(() => query(null));
      const failLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: 'missing@guc.edu.eg', password: 'wrong' });
      expect(failLogin.statusCode).toBe(401);
      expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({
        email: 'missing@guc.edu.eg',
        success: false,
      }));

      // Successful login
      jest.spyOn(User, 'findOne').mockImplementation(() => query({
        ...usersById[ADMIN_ID],
        comparePassword: jest.fn().mockResolvedValue(true),
      }));
      const okLogin = await request(app)
        .post('/api/auth/login')
        .send({ email: 'admin@guc.edu.eg', password: 'Password123!' });
      expect(okLogin.statusCode).toBe(200);
      expect(createSpy).toHaveBeenCalledWith(expect.objectContaining({
        email: 'admin@guc.edu.eg',
        success: true,
      }));

      // Administrator lists login activity
      const sampleTime = new Date('2026-12-07T10:15:00.000Z');
      jest.spyOn(LoginActivity, 'find').mockImplementation(() => query([
        { _id: 'la1', email: 'admin@guc.edu.eg', user: { fullName: 'Admin User', role: ROLES.ADMINISTRATOR }, role: ROLES.ADMINISTRATOR, success: true, reason: 'Login successful', createdAt: sampleTime },
        { _id: 'la2', email: 'missing@guc.edu.eg', user: null, role: null, success: false, reason: 'Invalid email or password', createdAt: sampleTime },
      ]));
      jest.spyOn(LoginActivity, 'countDocuments')
        .mockResolvedValueOnce(2)
        .mockResolvedValueOnce(1)
        .mockResolvedValueOnce(1);

      const listRes = await request(app)
        .get('/api/auth/login-activity')
        .set('Authorization', tokenFor(ADMIN_ID));

      expect(listRes.statusCode).toBe(200);
      expect(listRes.body.summary).toEqual({ total: 2, successful: 1, unsuccessful: 1 });
      expect(listRes.body.activities).toHaveLength(2);
      expect(listRes.body.activities[0]).toMatchObject({
        email: 'admin@guc.edu.eg',
        success: true,
        createdAt: sampleTime.toISOString(),
      });

      // Non-Administrator is rejected
      const forbidden = await request(app)
        .get('/api/auth/login-activity')
        .set('Authorization', tokenFor(COORD_ID));
      expect(forbidden.statusCode).toBe(403);
    });
  });
});
