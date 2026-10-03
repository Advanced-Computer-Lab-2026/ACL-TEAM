const request = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const app = require('../src/app');
const ROLES = require('../src/constants/roles');

jest.mock('../src/models/User', () => ({ find: jest.fn(), findById: jest.fn(), distinct: jest.fn() }));

const coordinatorId = '507f1f77bcf86cd799439011';
const advisorId = '507f191e810c19729de860ea';
const coordinator = { _id: coordinatorId, role: ROLES.COORDINATOR, isActive: true };
const advisor = { _id: advisorId, fullName: 'Dr. Test Advisor', email: 'advisor@guc.edu.eg' };
const student = { _id: '507f191e810c19729de860eb', fullName: 'Omar Hassan', email: 'omar.hassan@student.guc.edu.eg', studentId: '64-20001', role: ROLES.ADVISING_STUDENT, major: 'CS', currentSemester: 5, academicStanding: 'Good Academic Standing', advisor, workflowStatus: 'Draft', blockingStep: 'Advisor review', isActive: true };

function queryResult(result) {
  const query = { select: jest.fn(() => query), populate: jest.fn(() => query), sort: jest.fn(() => query), lean: jest.fn().mockResolvedValue(result) };
  return query;
}

function authHeader(role = ROLES.COORDINATOR) {
  User.findById.mockReturnValue({
    select: jest.fn().mockResolvedValue({ ...coordinator, role }),
  });
  return { Authorization: `Bearer ${jwt.sign({ id: coordinatorId }, process.env.JWT_SECRET)}` };
}

beforeEach(() => {
  process.env.JWT_SECRET = 'test-secret';
  jest.clearAllMocks();
  User.find.mockImplementation((query) => query.role === ROLES.ADVISOR ? queryResult([advisor]) : queryResult([student]));
  User.distinct.mockImplementation((field) => ({ major: ['CS'], currentSemester: [5], academicStanding: ['Good Academic Standing'], workflowStatus: ['Draft'], blockingStep: ['Advisor review'] }[field] || []));
});

describe('GET /api/students', () => {
  it('only permits Coordinators and Administrators', async () => {
    expect((await request(app).get('/api/students')).status).toBe(401);
    expect((await request(app).get('/api/students').set(authHeader(ROLES.ADVISOR))).status).toBe(403);
    expect((await request(app).get('/api/students').set(authHeader(ROLES.ADMINISTRATOR))).status).toBe(200);
  });

  it('returns normal and advising students with directory filter options', async () => {
    const response = await request(app).get('/api/students').set(authHeader());
    expect(response.status).toBe(200);
    expect(response.body.students).toEqual([expect.objectContaining({ studentId: '64-20001', workflowStatus: 'Draft', blockingStep: 'Advisor review' })]);
    expect(response.body.filterOptions).toEqual(expect.objectContaining({ advisors: [advisor], majors: ['CS'], currentSemesters: [5], accountStatuses: ['active', 'inactive'] }));
    expect(User.find).toHaveBeenCalledWith({ role: { $in: [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT] } });
  });

  it('combines search and all supported filters', async () => {
    const response = await request(app).get('/api/students').query({ search: 'Omar, 64-20001', studentType: ROLES.ADVISING_STUDENT, advisor: advisorId, major: 'CS', currentSemester: '5', academicStanding: 'Good Academic Standing', workflowStatus: 'Draft', blockingStep: 'Advisor review', accountStatus: 'active' }).set(authHeader());
    expect(response.status).toBe(200);
    const studentQuery = User.find.mock.calls.find(([query]) => query.role === ROLES.ADVISING_STUDENT)?.[0];
    expect(studentQuery).toEqual(expect.objectContaining({ role: ROLES.ADVISING_STUDENT, advisor: advisorId, currentSemester: 5, isActive: true }));
    expect(studentQuery.$and).toHaveLength(2);
    expect(studentQuery.major).toEqual(/CS/i);
    expect(studentQuery.workflowStatus).toEqual(/Draft/i);
  });

  it('rejects invalid filter values', async () => {
    const response = await request(app).get('/api/students?currentSemester=five').set(authHeader());
    expect(response.status).toBe(400);
    expect(response.body.message).toBe('Invalid current semester filter');
  });
});
