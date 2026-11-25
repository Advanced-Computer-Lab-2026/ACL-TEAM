const request = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const Course = require('../src/models/Course');
const CourseRegistration = require('../src/models/CourseRegistration');
const AdvisingScheduleDraft = require('../src/models/AdvisingScheduleDraft');
const app = require('../src/app');
const ROLES = require('../src/constants/roles');
const { ADVISING_REASONS } = require('../src/constants/advising');

const query = (doc) => {
  const q = Promise.resolve(doc);
  q.select = () => Promise.resolve(doc);
  return q;
};

jest.mock('../src/models/User', () => ({
  find: jest.fn(),
  findOne: jest.fn(),
  findById: jest.fn(),
  distinct: jest.fn(),
}));
jest.mock('../src/models/Course', () => ({ find: jest.fn() }));
jest.mock('../src/models/CourseRegistration', () => ({ find: jest.fn() }));
jest.mock('../src/models/AdvisingScheduleDraft', () => ({ find: jest.fn(), findOne: jest.fn() }));
jest.mock('../src/services/pendingWorkService', () => ({ workflowFor: jest.fn() }));
const { workflowFor } = require('../src/services/pendingWorkService');

const advisorId = '507f1f77bcf86cd799439011';
const otherAdvisorId = '507f191e810c19729de860ea';
const advisor = {
  _id: advisorId,
  fullName: 'Dr. Test Advisor',
  role: ROLES.ADVISOR,
  isActive: true,
};
const student = {
  _id: '507f191e810c19729de860eb',
  fullName: 'Test Student',
  studentId: '64-12345',
  email: 'test.student@student.guc.edu.eg',
  role: ROLES.ADVISING_STUDENT,
  major: 'CS',
  advisingReason: 'Probation',
  scheduleStatus: 'Submitted',
  pendingRequestType: 'Schedule change',
  advisor,
};
const normalStudent = {
  ...student,
  _id: '507f191e810c19729de860ec',
  fullName: 'Normal Student',
  studentId: '64-12346',
  email: 'normal.student@student.guc.edu.eg',
  role: ROLES.NORMAL_STUDENT,
  advisingReason: undefined,
};

function queryResult(result) {
  const query = {
    select: jest.fn(() => query),
    populate: jest.fn(() => query),
    sort: jest.fn(() => query),
    lean: jest.fn().mockResolvedValue(result),
  };
  return query;
}

function authHeader(userId = advisorId) {
  const token = jwt.sign({ id: userId }, process.env.JWT_SECRET);
  return { Authorization: `Bearer ${token}` };
}

describe('GET /api/advisor-students', () => {
  beforeEach(() => {
    process.env.JWT_SECRET = 'test-secret';
    User.find.mockReset();
    User.findOne.mockReset();
    User.findById.mockReset();
    User.distinct.mockReset();
    // No drafts in these fixtures, so the shared derivation reports Not Started.
    workflowFor.mockImplementation(async (ids) => new Map(ids.map((id) => [String(id), { workflowStatus: 'Not Started', blockingStep: 'Advisor must open the draft schedule' }])));
   User.findById.mockImplementation(() => query(advisor));
    User.find.mockImplementation(({ role }) =>
      queryResult(role === ROLES.ADVISOR ? [advisor] : [student])
    );
    Course.find.mockReturnValue(queryResult([]));
    CourseRegistration.find.mockReturnValue(queryResult([]));
    AdvisingScheduleDraft.findOne.mockReturnValue(queryResult(null));
    AdvisingScheduleDraft.find.mockReturnValue(queryResult([]));
    User.distinct.mockResolvedValue([]);
  });

  it('requires an authenticated advisor', async () => {
    const response = await request(app).get('/api/advisor-students');
    expect(response.status).toBe(401);

    User.findById.mockImplementationOnce(() => query({ ...advisor, role: ROLES.ADVISING_STUDENT }));
    const forbidden = await request(app)
      .get('/api/advisor-students')
      .set('Authorization', authHeader().Authorization);
    expect(forbidden.status).toBe(403);
  });

  it('returns the advising-student list and dynamic filter options', async () => {
    const response = await request(app)
      .get('/api/advisor-students')
      .set(authHeader());
    expect(response.status).toBe(200);
    expect(response.body.students).toEqual([expect.objectContaining({
      studentId: '64-12345',
      studentType: ROLES.ADVISING_STUDENT,
      major: 'CS',
      advisingReason: 'Probation',
      scheduleStatus: 'Not started',
      workflowStatus: 'Not Started',
      pendingRequestType: 'Schedule change',
      advisor: expect.objectContaining({ fullName: 'Dr. Test Advisor' }),
    })]);
    expect(response.body.filterOptions.advisors).toEqual([expect.objectContaining({ _id: advisorId })]);
    expect(response.body.filterOptions.advisingReasons).toEqual(ADVISING_REASONS);
    expect(User.find).toHaveBeenCalledWith({ role: { $in: [ROLES.ADVISING_STUDENT] } });
  });

  it('combines search and filters across students assigned to any advisor', async () => {
    const response = await request(app)
      .get('/api/advisor-students')
      .query({
        search: '64-12345',
        advisor: otherAdvisorId,
        major: 'CS',
        advisingReason: 'Course planning',
        scheduleStatus: 'Submitted',
        pendingRequestType: 'Schedule change',
      })
      .set(authHeader());
    expect(response.status).toBe(200);
    const studentQuery = User.find.mock.calls.find(([query]) => query.role?.$in?.includes(ROLES.ADVISING_STUDENT))[0];
    expect(studentQuery.advisor).toBe(otherAdvisorId);
    expect(studentQuery.major).toEqual(/CS/i);
    expect(studentQuery.advisingReason).toBeUndefined();
    expect(studentQuery.scheduleStatus).toEqual(/Submitted/i);
    expect(studentQuery.pendingRequestType).toEqual(/Schedule change/i);
    expect(studentQuery.$or).toEqual([
      { studentId: /64-12345/i },
      { fullName: /64-12345/i },
      { email: /64-12345/i },
    ]);
    expect(response.body.students).toHaveLength(0);
  });

  it('maps the current-advisor filter to the signed-in advisor', async () => {
    const response = await request(app)
      .get('/api/advisor-students?advisor=mine')
      .set(authHeader());
    expect(response.status).toBe(200);
    const studentQuery = User.find.mock.calls.find(([query]) => query.role?.$in?.includes(ROLES.ADVISING_STUDENT))[0];
    expect(studentQuery.advisor).toBe(advisorId);
  });

  it('matches each comma-separated term against any search field and combines it with filters', async () => {
    const response = await request(app)
      .get('/api/advisor-students')
      .query({ search: 'Karim, 61-20007', advisor: 'mine' })
      .set(authHeader());
    expect(response.status).toBe(200);
    const studentQuery = User.find.mock.calls.find(([query]) => query.role?.$in?.includes(ROLES.ADVISING_STUDENT))[0];
    expect(studentQuery.advisor).toBe(advisorId);
    expect(studentQuery.$and).toEqual([
      { $or: [{ studentId: /Karim/i }, { fullName: /Karim/i }, { email: /Karim/i }] },
      { $or: [{ studentId: /61-20007/i }, { fullName: /61-20007/i }, { email: /61-20007/i }] },
    ]);
  });

  it('lists advising students only (req 50)', async () => {
    const response = await request(app)
      .get('/api/advisor-students')
      .set(authHeader());

    expect(response.status).toBe(200);
    const studentQuery = User.find.mock.calls.find(([query]) => query.role?.$in)[0];
    expect(studentQuery.role).toEqual({ $in: [ROLES.ADVISING_STUDENT] });
    expect(User.distinct).toHaveBeenCalledWith('major', { role: { $in: [ROLES.ADVISING_STUDENT] } });
  });

  it('lets an advisor open a normal student record from the database-wide list', async () => {
    User.findOne.mockReturnValue(queryResult(normalStudent));
    Course.find.mockReturnValue(queryResult([]));
    CourseRegistration.find.mockReturnValue(queryResult([]));
    AdvisingScheduleDraft.findOne.mockReturnValue(queryResult(null));

    const response = await request(app)
      .get(`/api/advisor-students/${normalStudent._id}`)
      .set(authHeader());

    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({
      studentType: ROLES.NORMAL_STUDENT,
      fullName: 'Normal Student',
    });
    expect(User.findOne).toHaveBeenCalledWith({
      _id: normalStudent._id,
      role: { $in: [ROLES.ADVISING_STUDENT, ROLES.NORMAL_STUDENT] },
    });
  });
});