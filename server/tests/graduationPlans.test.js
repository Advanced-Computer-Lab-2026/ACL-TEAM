const request = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const Course = require('../src/models/Course');
const AdvisingScheduleDraft = require('../src/models/AdvisingScheduleDraft');
const GraduationPlan = require('../src/models/GraduationPlan');
const ExitExamDecision = require('../src/models/ExitExamDecision');
const ExitExamRequest = require('../src/models/ExitExamRequest');
const Term = require('../src/models/Term');
const { loadHistory } = require('../src/controllers/historyController');
const { futureTerms } = require('../src/services/graduationPlanService');
const app = require('../src/app');

jest.mock('../src/models/Course', () => ({
  find: jest.fn(),
}));
jest.mock('../src/models/User', () => ({
  findById: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
}));
jest.mock('../src/models/ExitExamDecision', () => ({
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));
jest.mock('../src/models/ExitExamRequest', () => ({
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));
jest.mock('../src/models/Term', () => ({
  find: jest.fn(),
}));
jest.mock('../src/controllers/historyController', () => ({
  ...jest.requireActual('../src/controllers/historyController'),
  loadHistory: jest.fn(),
}));
jest.mock('../src/models/GraduationPlan', () => ({
  find: jest.fn(),
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
  findOneAndDelete: jest.fn(),
}));

const ADVISOR_ID = '64b0000000000000000000aa';
const COORDINATOR_ID = '64b0000000000000000000cc';
const STUDENT_ID = '64b0000000000000000000bb';
const EXIT_REQUEST_ID = '64b0000000000000000000dd';
let role;

function query(value) {
  const chain = {
    select: () => chain,
    populate: () => chain,
    sort: () => chain,
    lean: () => Promise.resolve(value),
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
  };
  return chain;
}

function authHeader() {
  const id = role === 'Advisor' ? ADVISOR_ID : role === 'Coordinator' ? COORDINATOR_ID : STUDENT_ID;
  const token = jwt.sign({ id }, process.env.JWT_SECRET);
  return `Bearer ${token}`;
}

beforeEach(() => {
  jest.clearAllMocks();
  process.env.JWT_SECRET = 'graduation-plans-test-secret';
  role = 'Advisor';
  User.findById.mockImplementation((id) => query({
    _id: id,
    role: String(id) === ADVISOR_ID ? 'Advisor'
      : String(id) === COORDINATOR_ID ? 'Coordinator' : 'Normal Student',
    isActive: true,
    tokenVersion: 0,
  }));
  User.findOne.mockImplementation(() => query(null));
  User.find.mockImplementation(() => query([]));
  Course.find.mockImplementation(() => query([
    { code: 'CSEN 101', offeringSeason: ['Spring', 'Winter'] },
    { code: 'CSEN 201', offeringSeason: ['Spring', 'Winter'] },
  ]));
  Term.find.mockImplementation(() => query([]));
  ExitExamDecision.findOne.mockImplementation(() => query(null));
  ExitExamRequest.findOne.mockImplementation(() => query(null));
  ExitExamRequest.findOneAndUpdate.mockImplementation(() => query(null));
  loadHistory.mockResolvedValue({
    remainingCourses: [],
    failedCourses: [],
    completedCourses: [],
    currentCourses: [],
    exitExamSubstitution: null,
  });
});

describe('manual graduation-plan creation (req 103)', () => {
  const student = {
    _id: STUDENT_ID, advisor: ADVISOR_ID, role: 'Advising Student', faculty: 'Engineering', major: 'CS', currentSemester: 10,
  };
  const intro = { code: 'CSEN 101', name: 'Intro', creditHours: 4, offeringSeason: ['Winter', 'Spring'], prerequisites: [] };
  const advanced = { code: 'CSEN 201', name: 'Advanced', creditHours: 4, offeringSeason: ['Spring'], prerequisites: ['CSEN 101'] };

  it('creates a blank private draft with the next three terms and every remaining course unassigned', async () => {
    User.findOne.mockImplementation(() => query(student));
    Course.find.mockImplementation(() => query([intro, advanced]));
    loadHistory.mockResolvedValue({
      remainingCourses: [intro, advanced], failedCourses: [], completedCourses: [], currentCourses: [], exitExamSubstitution: null,
    });
    GraduationPlan.findOne.mockImplementation(() => query(null));
    GraduationPlan.findOneAndUpdate.mockImplementation((_, update) => query(update.$set));
    const draftLookup = jest.spyOn(AdvisingScheduleDraft, 'findOne').mockImplementation(() => query(null));

    try {
      const response = await request(app).post(`/api/graduation-plans/${STUDENT_ID}/generate`).set('Authorization', authHeader());
      expect(response.status).toBe(201);
      expect(response.body.message).toBe('Graduation plan created as a private draft.');
      const { plan } = response.body;
      expect(plan.status).toBe('Draft');
      expect(plan.terms.map(({ name, academicYear }) => `${name} ${academicYear}`))
        .toEqual(futureTerms([], new Date(), 3).map(({ name, academicYear }) => `${name} ${academicYear}`));
      expect(plan.terms.every((term) => term.courses.length === 0 && term.creditHours === 0)).toBe(true);
      expect(plan.unassignedCourses.map(({ code }) => code)).toEqual(['CSEN 101', 'CSEN 201']);
      expect(plan.unassignedCourses[1]).toMatchObject({ prerequisites: ['CSEN 101'], offeringSeasons: ['Spring'], creditHours: 4 });
      expect(plan.remainingCourseCount).toBe(2);
      expect(plan.totalCreditHours).toBe(0);
    } finally {
      draftLookup.mockRestore();
    }
  });

  it('does not create a second plan over an existing one', async () => {
    User.findOne.mockImplementation(() => query(student));
    GraduationPlan.findOne.mockImplementation(() => query({ advisor: ADVISOR_ID, status: 'Draft' }));

    const response = await request(app).post(`/api/graduation-plans/${STUDENT_ID}/generate`).set('Authorization', authHeader());
    expect(response.status).toBe(409);
    expect(response.body.message).toBe('This student already has a graduation plan. Edit or delete the draft instead.');
    expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('no longer generates plans for every assigned student at once', async () => {
    const response = await request(app).post('/api/graduation-plans/mine/generate').set('Authorization', authHeader());
    expect(response.status).toBe(404);
    expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
  });
});

describe('advisor graduation-plan permissions', () => {
  it('does not expose plan creation to non-advisor roles', async () => {
    role = 'Coordinator';
    const response = await request(app)
      .post(`/api/graduation-plans/${STUDENT_ID}/generate`)
      .set('Authorization', authHeader());

    expect(response.status).toBe(403);
  });

  it('does not allow an advisor to create a plan for another advisor’s student', async () => {
    const response = await request(app)
      .post(`/api/graduation-plans/${STUDENT_ID}/generate`)
      .set('Authorization', authHeader());

    expect(response.status).toBe(404);
    expect(response.body.message).toBe('Assigned student not found');
    expect(User.findOne).toHaveBeenCalledWith(expect.objectContaining({
      advisor: ADVISOR_ID,
      role: { $in: ['Advising Student'] },
    }));
  });

  it('lists only Advising Students assigned to the signed-in advisor', async () => {
    const response = await request(app)
      .get('/api/graduation-plans/mine')
      .set('Authorization', authHeader());

    expect(response.status).toBe(200);
    expect(response.body.students).toEqual([]);
    expect(User.find).toHaveBeenCalledWith({
      advisor: ADVISOR_ID,
      role: { $in: ['Advising Student'] },
    });
  });

  it('lets the owning Advisor view their student’s private draft', async () => {
    User.findById.mockImplementation((id) => query(String(id) === STUDENT_ID ? {
      _id: STUDENT_ID, role: 'Advising Student', advisor: ADVISOR_ID,
    } : {
      _id: id,
      role: String(id) === ADVISOR_ID ? 'Advisor' : 'Coordinator',
      isActive: true,
      tokenVersion: 0,
    }));
    const plan = { student: STUDENT_ID, advisor: ADVISOR_ID, status: 'Draft', terms: [] };
    GraduationPlan.findOne.mockImplementation(() => query(plan));

    const response = await request(app)
      .get(`/api/graduation-plans/${STUDENT_ID}/view`)
      .set('Authorization', authHeader());

    expect(response.status).toBe(200);
    expect(response.body.plan).toEqual(plan);
    expect(GraduationPlan.findOne).toHaveBeenCalledWith({ student: STUDENT_ID, advisor: ADVISOR_ID });
  });

  it('does not expose another Advisor’s submitted plan', async () => {
    User.findById.mockImplementation((id) => query(String(id) === STUDENT_ID ? {
      _id: STUDENT_ID, role: 'Advising Student', advisor: COORDINATOR_ID,
    } : {
      _id: id,
      role: String(id) === ADVISOR_ID ? 'Advisor' : 'Coordinator',
      isActive: true,
      tokenVersion: 0,
    }));

    const response = await request(app)
      .get(`/api/graduation-plans/${STUDENT_ID}/view`)
      .set('Authorization', authHeader());

    expect(response.status).toBe(404);
    expect(GraduationPlan.findOne).not.toHaveBeenCalled();
  });

  it('does not expose a private draft to the Coordinator', async () => {
    role = 'Coordinator';
    User.findById.mockImplementation((id) => query(String(id) === STUDENT_ID ? {
      _id: STUDENT_ID, role: 'Advising Student', advisor: ADVISOR_ID,
    } : {
      _id: id,
      role: String(id) === ADVISOR_ID ? 'Advisor' : 'Coordinator',
      isActive: true,
      tokenVersion: 0,
    }));
    GraduationPlan.findOne.mockImplementation(() => query(null));

    const response = await request(app)
      .get(`/api/graduation-plans/${STUDENT_ID}/view`)
      .set('Authorization', authHeader());

    expect(response.status).toBe(404);
    expect(GraduationPlan.findOne).toHaveBeenCalledWith({
      student: STUDENT_ID,
      status: { $in: ['Submitted', 'Accepted'] },
    });
  });

  it('lets the Coordinator view submitted plans', async () => {
    role = 'Coordinator';
    User.findById.mockImplementation((id) => query(String(id) === STUDENT_ID ? {
      _id: STUDENT_ID,
      role: 'Advising Student',
      advisor: ADVISOR_ID,
      fullName: 'Ada Student',
      studentId: '20-1111',
    } : {
      _id: id,
      role: String(id) === ADVISOR_ID ? 'Advisor' : 'Coordinator',
      isActive: true,
      tokenVersion: 0,
    }));
    const plan = { student: STUDENT_ID, advisor: ADVISOR_ID, status: 'Submitted', terms: [] };
    GraduationPlan.findOne.mockImplementation(() => query(plan));

    const response = await request(app)
      .get(`/api/graduation-plans/${STUDENT_ID}/view`)
      .set('Authorization', authHeader());

    expect(response.status).toBe(200);
    expect(response.body.plan).toEqual(plan);
    expect(response.body.student.fullName).toBe('Ada Student');
    expect(GraduationPlan.findOne).toHaveBeenCalledWith({
      student: STUDENT_ID,
      status: { $in: ['Submitted', 'Accepted'] },
    });
  });

  it('lets an Advising Student view their own graduation plan after Coordinator acceptance', async () => {
    role = 'Advising Student';
    User.findById.mockImplementation((id) => query({
      _id: id,
      role: 'Advising Student',
      fullName: 'Ada Student',
      studentId: '20-1111',
      isActive: true,
      tokenVersion: 0,
    }));
    const plan = {
      student: STUDENT_ID,
      advisor: ADVISOR_ID,
      status: 'Accepted',
      coordinatorDecision: { decision: 'Accepted' },
      terms: [],
    };
    GraduationPlan.findOne.mockImplementation(() => query(plan));

    const response = await request(app)
      .get(`/api/graduation-plans/${STUDENT_ID}/view`)
      .set('Authorization', authHeader());

    expect(response.status).toBe(200);
    expect(response.body.plan).toEqual(plan);
    expect(GraduationPlan.findOne).toHaveBeenCalledWith({
      student: STUDENT_ID,
      status: 'Accepted',
      'coordinatorDecision.decision': 'Accepted',
    });
  });

  it('does not expose a plan before Coordinator acceptance or another student’s plan', async () => {
    role = 'Advising Student';
    User.findById.mockImplementation((id) => query({
      _id: id,
      role: 'Advising Student',
      fullName: 'Ada Student',
      studentId: '20-1111',
      isActive: true,
      tokenVersion: 0,
    }));
    GraduationPlan.findOne.mockImplementation(() => query(null));

    const pending = await request(app)
      .get(`/api/graduation-plans/${STUDENT_ID}/view`)
      .set('Authorization', authHeader());
    const otherStudent = await request(app)
      .get(`/api/graduation-plans/${ADVISOR_ID}/view`)
      .set('Authorization', authHeader());

    expect(pending.status).toBe(404);
    expect(GraduationPlan.findOne).toHaveBeenCalledWith({
      student: STUDENT_ID,
      status: 'Accepted',
      'coordinatorDecision.decision': 'Accepted',
    });
    expect(otherStudent.status).toBe(404);
    expect(GraduationPlan.findOne).toHaveBeenCalledTimes(1);
  });

  it('does not allow an advisor to record an exit-exam result for another advisor’s student', async () => {
    const response = await request(app)
      .post(`/api/graduation-plans/${STUDENT_ID}/exit-exam`)
      .set('Authorization', authHeader())
      .send({ courseCode: 'CSEN 101', decision: 'Passed' });

    expect(response.status).toBe(404);
    expect(response.body.message).toBe('Assigned advising student not found');
  });

  it('allows updating a draft plan but blocks submitted plans', async () => {
    const draftPlan = {
      _id: 'plan-1',
      student: STUDENT_ID,
      advisor: ADVISOR_ID,
      status: 'Draft',
      terms: [{
        name: 'Spring',
        academicYear: '2027/2028',
        creditHourLimit: 21,
        creditHours: 4,
        courses: [{
          code: 'CSEN 101',
          name: 'Intro',
          creditHours: 4,
          prerequisites: [],
          offeringSeasons: ['Spring'],
        }],
      }],
      totalCreditHours: 4,
      remainingCourseCount: 1,
    };
    User.findOne.mockImplementation(() => query({
      _id: STUDENT_ID,
      advisor: ADVISOR_ID,
      role: 'Advising Student',
      studentId: '20-1111',
      fullName: 'Ada Student',
      email: 'ada@example.com',
      faculty: 'Engineering',
      major: 'CS',
      isActive: true,
      tokenVersion: 0,
    }));
    GraduationPlan.findOne.mockImplementation(() => query(draftPlan));
    GraduationPlan.findOneAndUpdate.mockImplementation(() => query({
      ...draftPlan,
      totalCreditHours: 4,
      remainingCourseCount: 1,
      status: 'Draft',
    }));

    const updated = await request(app)
      .put(`/api/graduation-plans/${STUDENT_ID}`)
      .set('Authorization', authHeader())
      .send({ assignments: [{ courseCode: 'CSEN 101', termKey: '2027/2028:Spring' }] });

    expect(updated.status).toBe(200);
    expect(updated.body.message).toBe('Graduation plan updated.');
    expect(updated.body.plan.status).toBe('Draft');

    GraduationPlan.findOne.mockImplementation(() => query({ ...draftPlan, status: 'Submitted' }));
    const rejected = await request(app)
      .put(`/api/graduation-plans/${STUDENT_ID}`)
      .set('Authorization', authHeader())
      .send({ terms: [] });

    expect(rejected.status).toBe(409);
    expect(rejected.body.message).toBe('A submitted graduation plan cannot be updated.');
  });

  it('keeps an accepted graduation plan read-only and prevents deletion', async () => {
    User.findOne.mockImplementation(() => query({
      _id: STUDENT_ID,
      advisor: ADVISOR_ID,
      role: 'Advising Student',
    }));
    GraduationPlan.findOne.mockImplementation(() => query({
      student: STUDENT_ID,
      advisor: ADVISOR_ID,
      status: 'Accepted',
    }));

    const updated = await request(app)
      .put(`/api/graduation-plans/${STUDENT_ID}`)
      .set('Authorization', authHeader())
      .send({ status: 'Draft', terms: [] });
    const deleted = await request(app)
      .delete(`/api/graduation-plans/${STUDENT_ID}`)
      .set('Authorization', authHeader());

    expect(updated.status).toBe(409);
    expect(updated.body.message).toBe('An accepted graduation plan cannot be updated.');
    expect(deleted.status).toBe(409);
    expect(deleted.body.message).toBe('An accepted graduation plan cannot be deleted.');
    expect(GraduationPlan.findOneAndDelete).not.toHaveBeenCalled();
  });

  it('lets an Advisor assign a rejected exit-exam course to a valid planned term', async () => {
    const draftPlan = {
      _id: 'plan-1',
      student: STUDENT_ID,
      advisor: ADVISOR_ID,
      status: 'Draft',
      terms: [
        {
          name: 'Spring',
          academicYear: '2027/2028',
          creditHourLimit: 6,
          creditHours: 4,
          courses: [{
            code: 'CSEN 101',
            name: 'Intro',
            creditHours: 4,
            prerequisites: [],
            offeringSeasons: ['Spring'],
          }],
        },
        {
          name: 'Winter',
          academicYear: '2028/2029',
          creditHourLimit: 6,
          creditHours: 0,
          courses: [],
        },
      ],
      unassignedCourses: [{
        code: 'CSEN 201',
        name: 'Advanced',
        reason: 'Exit-exam request rejected.',
        creditHours: 2,
        prerequisites: [],
        offeringSeasons: ['Winter'],
      }],
      totalCreditHours: 4,
      remainingCourseCount: 2,
    };
    User.findOne.mockImplementation(() => query({
      _id: STUDENT_ID,
      advisor: ADVISOR_ID,
      role: 'Advising Student',
      faculty: 'Engineering',
      major: 'CS',
    }));
    GraduationPlan.findOne.mockImplementation(() => query(draftPlan));
    Course.find.mockImplementation(() => query([
      { code: 'CSEN 101', name: 'Intro', creditHours: 4, prerequisites: [], offeringSeason: ['Spring'] },
      { code: 'CSEN 201', name: 'Advanced', creditHours: 2, prerequisites: [], offeringSeason: ['Winter'] },
    ]));
    GraduationPlan.findOneAndUpdate.mockImplementation((_filter, update) => query({
      ...draftPlan,
      ...update.$set,
    }));

    const response = await request(app)
      .put(`/api/graduation-plans/${STUDENT_ID}`)
      .set('Authorization', authHeader())
      .send({
        assignments: [
          { courseCode: 'CSEN 101', termKey: '2027/2028:Spring' },
          { courseCode: 'CSEN 201', termKey: '2028/2029:Winter' },
        ],
      });

    expect(response.status).toBe(200);
    expect(response.body.plan.unassignedCourses).toEqual([]);
    expect(response.body.plan.terms[1].courses).toEqual([
      expect.objectContaining({ code: 'CSEN 201', creditHours: 2 }),
    ]);
  });

  it('only submits a complete draft or one approved unassigned failed course', async () => {
    const [nextTerm] = futureTerms([], new Date(), 1);
    const draftPlan = {
      student: STUDENT_ID,
      advisor: ADVISOR_ID,
      status: 'Draft',
      terms: [{
        name: nextTerm.name,
        academicYear: nextTerm.academicYear,
        creditHourLimit: 21,
        creditHours: 4,
        courses: [{ code: 'CSEN 101', name: 'Intro', creditHours: 4, prerequisites: [] }],
      }],
      unassignedCourses: [{ code: 'CSEN 201', name: 'Advanced', reason: 'No valid placement remains.' }],
      totalCreditHours: 4,
      remainingCourseCount: 1,
    };
    User.findOne.mockImplementation(() => query({
      _id: STUDENT_ID,
      advisor: ADVISOR_ID,
      role: 'Advising Student',
      faculty: 'Engineering',
      major: 'CS',
    }));
    GraduationPlan.findOne.mockImplementation(() => query(draftPlan));
    loadHistory.mockResolvedValue({
      remainingCourses: [{ code: 'CSEN 101' }, { code: 'CSEN 201' }],
      failedCourses: [{ code: 'CSEN 201' }],
      completedCourses: [],
      currentCourses: [],
      exitExamSubstitution: null,
    });

    const blocked = await request(app)
      .put(`/api/graduation-plans/${STUDENT_ID}`)
      .set('Authorization', authHeader())
      .send({ status: 'Submitted' });

    expect(blocked.status).toBe(400);
    expect(blocked.body.message).toContain('CSEN 201 is not assigned');
    expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();

    ExitExamRequest.findOne.mockImplementation(() => query({ courseCode: 'CSEN 201', status: 'Approved' }));
    GraduationPlan.findOneAndUpdate.mockImplementation(() => query({ ...draftPlan, status: 'Submitted' }));
    const submitted = await request(app)
      .put(`/api/graduation-plans/${STUDENT_ID}`)
      .set('Authorization', authHeader())
      .send({ status: 'Submitted' });

    expect(submitted.status).toBe(200);
    expect(submitted.body.message).toContain('awaiting the Coordinator');
    expect(GraduationPlan.findOneAndUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ status: { $nin: ['Submitted', 'Accepted'] } }),
      expect.objectContaining({ $set: expect.objectContaining({ status: 'Submitted' }) }),
      expect.any(Object)
    );

    ExitExamDecision.findOne.mockImplementation(() => query({
      courseCode: 'CSEN 201',
      decision: 'Failed',
    }));
    const failedExam = await request(app)
      .put(`/api/graduation-plans/${STUDENT_ID}`)
      .set('Authorization', authHeader())
      .send({ status: 'Submitted' });

    expect(failedExam.status).toBe(400);
    expect(failedExam.body.message).toContain('CSEN 201 is not assigned');
  });

  it('allows an Advisor to request an exit exam only for the sole unassigned failed course', async () => {
    User.findOne.mockImplementation(() => query({
      _id: STUDENT_ID,
      advisor: ADVISOR_ID,
      role: 'Advising Student',
      faculty: 'Engineering',
      major: 'CS',
    }));
    GraduationPlan.findOne.mockImplementation(() => query({
      status: 'Draft',
      unassignedCourses: [{ code: 'CSEN 201', name: 'Advanced', reason: 'No valid placement remains.' }],
    }));
    loadHistory.mockResolvedValue({
      remainingCourses: [{ code: 'CSEN 201' }],
      failedCourses: [{ code: 'CSEN 201' }],
      completedCourses: [],
      currentCourses: [],
      exitExamSubstitution: null,
    });
    ExitExamRequest.findOneAndUpdate.mockImplementation(() => query({
      student: STUDENT_ID,
      courseCode: 'CSEN 201',
      status: 'Pending',
    }));

    const response = await request(app)
      .post(`/api/graduation-plans/${STUDENT_ID}/exit-exam`)
      .set('Authorization', authHeader())
      .send({
        action: 'request',
        courseCode: 'CSEN 201',
        reason: 'The course has no valid placement in the remaining plan terms.',
      });

    expect(response.status).toBe(201);
    expect(response.body.exitExamRequest.status).toBe('Pending');
    expect(ExitExamRequest.findOneAndUpdate).toHaveBeenCalledWith(
      { student: STUDENT_ID },
      expect.objectContaining({
        $set: expect.objectContaining({ courseCode: 'CSEN 201', status: 'Pending' }),
      }),
      expect.any(Object)
    );
  });

  it('requires an Advisor to place a course after the Coordinator rejects its exit-exam request', async () => {
    User.findOne.mockImplementation(() => query({
      _id: STUDENT_ID,
      advisor: ADVISOR_ID,
      role: 'Advising Student',
      faculty: 'Engineering',
      major: 'CS',
    }));
    GraduationPlan.findOne.mockImplementation(() => query({
      status: 'Draft',
      unassignedCourses: [{ code: 'CSEN 201', name: 'Advanced', reason: 'No valid placement remains.' }],
    }));
    ExitExamRequest.findOne.mockImplementation(() => query({ status: 'Rejected' }));
    loadHistory.mockResolvedValue({
      remainingCourses: [{ code: 'CSEN 201' }],
      failedCourses: [{ code: 'CSEN 201' }],
      completedCourses: [],
      currentCourses: [],
      exitExamSubstitution: null,
    });

    const response = await request(app)
      .post(`/api/graduation-plans/${STUDENT_ID}/exit-exam`)
      .set('Authorization', authHeader())
      .send({
        action: 'request',
        courseCode: 'CSEN 201',
        reason: 'Request another chance after the decision.',
      });

    expect(response.status).toBe(409);
    expect(response.body.message).toContain('Assign the course to a valid term');
    expect(ExitExamRequest.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('lets a Coordinator approve or reject a pending exit-exam request with a response note', async () => {
    role = 'Coordinator';
    ExitExamRequest.findOneAndUpdate.mockImplementation(() => query({
      _id: EXIT_REQUEST_ID,
      student: STUDENT_ID,
      courseCode: 'CSEN 201',
      status: 'Approved',
      responseNote: 'Eligible under the placement rules.',
    }));

    const response = await request(app)
      .patch(`/api/graduation-plans/${STUDENT_ID}`)
      .set('Authorization', authHeader())
      .send({
        exitExamRequestDecision: {
          requestId: EXIT_REQUEST_ID,
          status: 'Approved',
          responseNote: 'Eligible under the placement rules.',
        },
      });

    expect(response.status).toBe(200);
    expect(response.body.request.status).toBe('Approved');
    expect(ExitExamRequest.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: EXIT_REQUEST_ID, student: STUDENT_ID, status: 'Pending' },
      expect.objectContaining({
        $set: expect.objectContaining({ status: 'Approved', responseNote: 'Eligible under the placement rules.' }),
      }),
      expect.any(Object)
    );
    expect(GraduationPlan.findOneAndUpdate).toHaveBeenCalledWith(
      {
        student: STUDENT_ID,
        status: 'Draft',
        'unassignedCourses.code': 'CSEN 201',
      },
      {
        $set: {
          exitExamSubstitution: { courseCode: 'CSEN 201', decision: 'Approved' },
        },
      },
      expect.any(Object)
    );
  });

  it('does not represent a rejected exit-exam request as an approved substitution', async () => {
    role = 'Coordinator';
    ExitExamRequest.findOneAndUpdate.mockImplementation(() => query({
      _id: EXIT_REQUEST_ID,
      student: STUDENT_ID,
      courseCode: 'CSEN 201',
      status: 'Rejected',
      responseNote: 'The course has a valid upcoming term.',
    }));

    const response = await request(app)
      .patch(`/api/graduation-plans/${STUDENT_ID}`)
      .set('Authorization', authHeader())
      .send({
        exitExamRequestDecision: {
          requestId: EXIT_REQUEST_ID,
          status: 'Rejected',
          responseNote: 'The course has a valid upcoming term.',
        },
      });

    expect(response.status).toBe(200);
    expect(response.body.request.status).toBe('Rejected');
    expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('lets the Coordinator accept a submitted plan within one year and stores the response note', async () => {
    role = 'Coordinator';
    const plan = {
      student: STUDENT_ID,
      advisor: ADVISOR_ID,
      status: 'Submitted',
      terms: futureTerms([], new Date(), 3).slice(0, 2).map((term) => ({
        ...term,
        creditHourLimit: 21,
        creditHours: 3,
        courses: [{ code: 'CSEN 101', name: 'Intro', creditHours: 3 }],
      })),
    };
    GraduationPlan.findOne.mockImplementation(() => query(plan));
    GraduationPlan.findOneAndUpdate.mockImplementation((_filter, update) => query({
      ...plan,
      ...update.$set,
    }));

    const response = await request(app)
      .patch(`/api/graduation-plans/${STUDENT_ID}`)
      .set('Authorization', authHeader())
      .send({
        graduationPlanDecision: {
          status: 'Accepted',
          responseNote: 'Requirements are achievable within one year.',
        },
      });

    expect(response.status).toBe(200);
    expect(response.body.plan).toMatchObject({
      status: 'Accepted',
      coordinatorDecision: {
        decision: 'Accepted',
        responseNote: 'Requirements are achievable within one year.',
        reviewedBy: COORDINATOR_ID,
      },
    });
    expect(GraduationPlan.findOneAndUpdate).toHaveBeenCalledWith(
      { student: STUDENT_ID, status: 'Submitted' },
      expect.objectContaining({
        $set: expect.objectContaining({
          status: 'Accepted',
          coordinatorDecision: expect.objectContaining({ decision: 'Accepted' }),
        }),
      }),
      expect.any(Object)
    );
  });

  it('rejects acceptance when a submitted plan extends beyond one year', async () => {
    role = 'Coordinator';
    const plan = {
      student: STUDENT_ID,
      status: 'Submitted',
      terms: futureTerms([], new Date(), 4).slice(0, 4).map((term) => ({
        ...term,
        courses: [{ code: 'CSEN 101' }],
      })),
    };
    GraduationPlan.findOne.mockImplementation(() => query(plan));

    const response = await request(app)
      .patch(`/api/graduation-plans/${STUDENT_ID}`)
      .set('Authorization', authHeader())
      .send({
        graduationPlanDecision: {
          status: 'Accepted',
          responseNote: 'Requirements are achievable within one year.',
        },
      });

    expect(response.status).toBe(400);
    expect(response.body.message).toContain('extends beyond the next year');
    expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('returns a rejected plan to its private draft owner with the Coordinator note', async () => {
    role = 'Coordinator';
    const plan = { student: STUDENT_ID, advisor: ADVISOR_ID, status: 'Submitted', terms: [] };
    GraduationPlan.findOne.mockImplementation(() => query(plan));
    GraduationPlan.findOneAndUpdate.mockImplementation((_filter, update) => query({
      ...plan,
      ...update.$set,
    }));

    const rejected = await request(app)
      .patch(`/api/graduation-plans/${STUDENT_ID}`)
      .set('Authorization', authHeader())
      .send({
        graduationPlanDecision: {
          status: 'Rejected',
          responseNote: 'Please revise the completion schedule.',
        },
      });

    expect(rejected.status).toBe(200);
    expect(rejected.body.plan).toMatchObject({
      status: 'Draft',
      advisor: ADVISOR_ID,
      coordinatorDecision: {
        decision: 'Rejected',
        responseNote: 'Please revise the completion schedule.',
      },
    });
    expect(GraduationPlan.findOneAndUpdate).toHaveBeenCalledWith(
      { student: STUDENT_ID, status: 'Submitted' },
      expect.objectContaining({
        $set: expect.objectContaining({
          status: 'Draft',
          coordinatorDecision: expect.objectContaining({ decision: 'Rejected' }),
        }),
      }),
      expect.any(Object)
    );
  });

  it('rejects advisor edits that schedule a course before its prerequisite', async () => {
    User.findOne.mockImplementation(() => query({
      _id: STUDENT_ID,
      advisor: ADVISOR_ID,
      role: 'Advising Student',
      faculty: 'Engineering',
      major: 'CS',
    }));
    GraduationPlan.findOne.mockImplementation(() => query({
      student: STUDENT_ID,
      advisor: ADVISOR_ID,
      status: 'Draft',
      terms: [
        {
          name: 'Spring',
          academicYear: '2026/2027',
          creditHourLimit: 21,
          creditHours: 4,
          courses: [{ code: 'CSEN 101', name: 'Intro', creditHours: 4, prerequisites: [] }],
        },
        {
          name: 'Winter',
          academicYear: '2027/2028',
          creditHourLimit: 21,
          creditHours: 4,
          courses: [{ code: 'CSEN 201', name: 'Advanced', creditHours: 4, prerequisites: ['CSEN 101'] }],
        },
      ],
    }));

    const response = await request(app)
      .put(`/api/graduation-plans/${STUDENT_ID}`)
      .set('Authorization', authHeader())
      .send({
        assignments: [
          { courseCode: 'CSEN 101', termKey: '2027/2028:Winter' },
          { courseCode: 'CSEN 201', termKey: '2026/2027:Spring' },
        ],
      });

    expect(response.status).toBe(400);
    expect(response.body.message).toBe('CSEN 201 must be scheduled after its prerequisite CSEN 101.');
    expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('deletes only the signed-in advisor’s draft plan', async () => {
    User.findOne.mockImplementation(() => query({
      _id: STUDENT_ID,
      advisor: ADVISOR_ID,
      role: 'Advising Student',
    }));
    GraduationPlan.findOne.mockImplementation(() => query({
      student: STUDENT_ID,
      advisor: ADVISOR_ID,
      status: 'Draft',
    }));
    GraduationPlan.findOneAndDelete.mockImplementation(() => query({ status: 'Draft' }));

    const deleted = await request(app)
      .delete(`/api/graduation-plans/${STUDENT_ID}`)
      .set('Authorization', authHeader());

    expect(deleted.status).toBe(200);
    expect(deleted.body.message).toBe('Private graduation-plan draft deleted.');
    expect(GraduationPlan.findOneAndDelete).toHaveBeenCalledWith({
      student: STUDENT_ID,
      advisor: ADVISOR_ID,
      status: { $nin: ['Submitted', 'Accepted'] },
    });

    GraduationPlan.findOne.mockImplementation(() => query({
      student: STUDENT_ID,
      advisor: ADVISOR_ID,
      status: 'Submitted',
    }));
    const rejected = await request(app)
      .delete(`/api/graduation-plans/${STUDENT_ID}`)
      .set('Authorization', authHeader());

    expect(rejected.status).toBe(409);
    expect(rejected.body.message).toBe('A submitted graduation plan cannot be deleted.');
  });

  it('requires an existing draft before updating plan assignments', async () => {
    User.findOne.mockImplementation(() => query({
      _id: STUDENT_ID,
      advisor: ADVISOR_ID,
      role: 'Advising Student',
      studentId: '20-1111',
      fullName: 'Ada Student',
    }));
    GraduationPlan.findOne.mockImplementation(() => query(null));
    const response = await request(app)
      .put(`/api/graduation-plans/${STUDENT_ID}`)
      .set('Authorization', authHeader())
      .send({ status: 'Draft', assignments: [] });

    expect(response.status).toBe(404);
    expect(response.body.message).toBe('Graduation plan not found');
    expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('does not expose another advisor’s private draft to updates', async () => {
    GraduationPlan.findOneAndUpdate.mockClear();
    User.findOne.mockImplementation(() => query({
      _id: STUDENT_ID,
      advisor: ADVISOR_ID,
      role: 'Advising Student',
    }));
    GraduationPlan.findOne.mockImplementation(() => query({
      student: STUDENT_ID,
      advisor: '64b0000000000000000000cc',
      status: 'Draft',
    }));

    const response = await request(app)
      .put(`/api/graduation-plans/${STUDENT_ID}`)
      .set('Authorization', authHeader())
      .send({ status: 'Draft', terms: [] });

    expect(response.status).toBe(404);
    expect(response.body.message).toBe('Graduation plan not found');
    expect(GraduationPlan.findOneAndUpdate).not.toHaveBeenCalled();
  });
});

describe('student exit-exam request status (req 115)', () => {
  const asAdvisingStudent = () => {
    role = 'Advising Student';
    User.findById.mockImplementation((id) => query({ _id: id, role: 'Advising Student', isActive: true, tokenVersion: 0 }));
  };

  test('the advising student sees the status and the Coordinator response of their own newest request', async () => {
    asAdvisingStudent();
    ExitExamRequest.findOne.mockImplementation(() => query({ courseCode: 'CSEN 201', status: 'Rejected', responseNote: 'Retake the course.' }));
    const res = await request(app).get('/api/graduation-plans/me/exit-exam').set('Authorization', authHeader());
    expect(res.status).toBe(200);
    expect(res.body.request).toMatchObject({ courseCode: 'CSEN 201', status: 'Rejected', responseNote: 'Retake the course.' });
    expect(ExitExamRequest.findOne).toHaveBeenCalledWith({ student: STUDENT_ID });
  });

  test('returns null when no request exists and refuses other roles', async () => {
    asAdvisingStudent();
    const res = await request(app).get('/api/graduation-plans/me/exit-exam').set('Authorization', authHeader());
    expect(res.status).toBe(200);
    expect(res.body.request).toBeNull();
    role = 'Advisor';
    User.findById.mockImplementation((id) => query({ _id: id, role: 'Advisor', isActive: true, tokenVersion: 0 }));
    expect((await request(app).get('/api/graduation-plans/me/exit-exam').set('Authorization', authHeader())).status).toBe(403);
  });
});

describe('coordinator graduation-plan list (reqs 110-112)', () => {
  const plans = [
    { _id: 'p1', status: 'Submitted', submittedAt: '2026-11-10T10:00:00Z', student: { studentId: '61-1001', fullName: 'Amr' }, advisor: { fullName: 'Dr. Salma Adel', email: 'salma@guc.edu.eg' } },
    { _id: 'p2', status: 'Accepted', submittedAt: '2026-11-01T10:00:00Z', student: { studentId: '61-2002', fullName: 'Hoda' }, advisor: { fullName: 'Dr. Omar Hassan', email: 'omar@guc.edu.eg' } },
  ];
  beforeEach(() => {
    role = 'Coordinator';
    GraduationPlan.find.mockImplementation(() => query(plans));
  });
  const list = (params = '') => request(app).get(`/api/graduation-plans${params}`).set('Authorization', authHeader());

  test('lists submitted and accepted plans only, never private drafts', async () => {
    const res = await list();
    expect(res.status).toBe(200);
    expect(res.body.plans).toHaveLength(2);
    expect(GraduationPlan.find).toHaveBeenCalledWith({ status: { $in: ['Submitted', 'Accepted'] } });
  });

  test('filters by status, Advisor and Cairo submission dates', async () => {
    await list(`?status=Submitted&advisor=${ADVISOR_ID}&from=2026-11-01&to=2026-11-10`);
    const filter = GraduationPlan.find.mock.calls[0][0];
    expect(filter).toMatchObject({ status: 'Submitted', advisor: ADVISOR_ID });
    expect(filter.submittedAt.$gte.toISOString()).toBe('2026-10-31T22:00:00.000Z');
    expect(filter.submittedAt.$lte.toISOString()).toBe('2026-11-10T21:59:59.999Z');
    expect((await list('?status=Draft')).status).toBe(400);
    expect((await list('?from=2026-11-10&to=2026-11-01')).status).toBe(400);
  });

  test('searches by student ID, Advisor name or Advisor email', async () => {
    expect((await list('?search=61-2002')).body.plans.map((p) => p._id)).toEqual(['p2']);
    expect((await list('?search=salma')).body.plans.map((p) => p._id)).toEqual(['p1']);
    expect((await list('?search=omar@guc')).body.plans.map((p) => p._id)).toEqual(['p2']);
  });

  test('only the Coordinator may list plans', async () => {
    role = 'Advisor';
    expect((await list()).status).toBe(403);
  });
});
