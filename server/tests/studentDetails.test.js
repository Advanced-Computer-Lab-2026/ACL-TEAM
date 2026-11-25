const request = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const Course = require('../src/models/Course');
const CourseRegistration = require('../src/models/CourseRegistration');
const AdvisingScheduleDraft = require('../src/models/AdvisingScheduleDraft');
const app = require('../src/app');

jest.mock('../src/models/User', () => ({ findById: jest.fn(), findOne: jest.fn() }));
jest.mock('../src/models/Course', () => ({ find: jest.fn() }));
jest.mock('../src/models/CourseRegistration', () => ({ find: jest.fn() }));
jest.mock('../src/models/AdvisingScheduleDraft', () => ({ findOne: jest.fn() }));
jest.mock('../src/services/pendingWorkService', () => ({ workflowFor: jest.fn() }));
const { workflowFor } = require('../src/services/pendingWorkService');

const USER_ID = '64b0000000000000000000aa';
const STUDENT_ID = '64b0000000000000000000bb';

// Works for await, .select() / .populate() / .lean() chains
const query = (doc) => {
  const q = { select: () => q, populate: () => q, lean: () => q, then: (ok, fail) => Promise.resolve(doc).then(ok, fail) };
  return q;
};

const student = (extra = {}) => ({
  _id: STUDENT_ID, studentId: '64-20001', fullName: 'Omar Hassan', email: 'omar.hassan@student.guc.edu.eg',
  role: 'Advising Student', faculty: 'MET', major: 'CS', gpa: 3.8, studyGroup: '5th', currentSemester: 5,
  academicStanding: 'Probation', enrollmentStatus: 'active', workflowStatus: 'Draft', blockingStep: 'Advisor review',
  isActive: true, updatedAt: '2026-10-04T10:00:00.000Z',
  advisor: { _id: 'a1', fullName: 'Dr. Laila Mansour', email: 'laila.mansour@guc.edu.eg' },
  password: 'hash', tokenVersion: 3, resetOtpHash: 'otp',
  ...extra,
});

let target;
const loginAs = (role) => {
  const caller = { _id: USER_ID, fullName: 'Caller', role, isActive: true };
  User.findById.mockImplementation((id) => query(String(id) === USER_ID ? caller : target));
  User.findOne.mockImplementation((filter) => query(
    (filter.studentId && filter.studentId === target.studentId) || (filter.email && filter.email === target.email)
      ? target : null));
  return `Bearer ${jwt.sign({ id: USER_ID }, process.env.JWT_SECRET)}`;
};

beforeEach(() => {
  process.env.JWT_SECRET = 'test-secret';
  jest.clearAllMocks();
  target = student();
  Course.find.mockReturnValue(query([]));
  CourseRegistration.find.mockReturnValue(query([]));
  AdvisingScheduleDraft.findOne.mockReturnValue(query(null));
  // No draft yet, so the shared derivation reports Not Started.
  workflowFor.mockImplementation(async (ids) => new Map(ids.map((id) => [String(id), { workflowStatus: 'Not Started', blockingStep: 'Advisor must open the draft schedule' }])));
});

describe('GET /api/students/:studentId', () => {
  it('needs a login', async () => {
    expect((await request(app).get(`/api/students/${STUDENT_ID}`)).statusCode).toBe(401);
  });

  it.each(['Advisor', 'Advising Student', 'Normal Student'])('refuses a %s', async (role) => {
    const res = await request(app).get(`/api/students/${STUDENT_ID}`).set('Authorization', loginAs(role));
    expect(res.statusCode).toBe(403);
  });

  it.each(['Coordinator', 'Administrator'])('lets a %s open a student by database id', async (role) => {
    const res = await request(app).get(`/api/students/${STUDENT_ID}`).set('Authorization', loginAs(role));
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({
      fullName: 'Omar Hassan', studentId: '64-20001', studentType: 'Advising Student', major: 'CS',
      currentSemester: 5, academicStanding: 'Probation', workflowStatus: 'Not Started', accountStatus: 'active',
      advisingReason: 'Probation', scheduleStatus: 'Not started', standardCreditHourAllowance: 30,
      creditHourAllowance: 23, bachelorProjectEligible: false,
      advisor: { fullName: 'Dr. Laila Mansour', email: 'laila.mansour@guc.edu.eg' },
    });
  });

  it('finds a student by student ID and by GUC email', async () => {
    const token = loginAs('Coordinator');
    expect((await request(app).get('/api/students/64-20001').set('Authorization', token)).statusCode).toBe(200);
    expect((await request(app).get('/api/students/Omar.Hassan@student.guc.edu.eg').set('Authorization', token)).statusCode).toBe(200);
  });

  it('shows a student without an advisor and an inactive account', async () => {
    target = student({ advisor: null, isActive: false });
    const res = await request(app).get(`/api/students/${STUDENT_ID}`).set('Authorization', loginAs('Administrator'));
    expect(res.body.advisor).toBeNull();
    expect(res.body.accountStatus).toBe('inactive');
  });

  it('never returns private fields', async () => {
    const res = await request(app).get(`/api/students/${STUDENT_ID}`).set('Authorization', loginAs('Coordinator'));
    expect(res.body).not.toHaveProperty('password');
    expect(res.body).not.toHaveProperty('tokenVersion');
    expect(res.body).not.toHaveProperty('resetOtpHash');
  });

  it('returns 404 for an unknown student', async () => {
    const res = await request(app).get('/api/students/64-99999').set('Authorization', loginAs('Coordinator'));
    expect(res.statusCode).toBe(404);
  });

  it('returns 404 when the user is not a student', async () => {
    target = student({ role: 'Advisor' });
    const res = await request(app).get(`/api/students/${STUDENT_ID}`).set('Authorization', loginAs('Coordinator'));
    expect(res.statusCode).toBe(404);
  });
});