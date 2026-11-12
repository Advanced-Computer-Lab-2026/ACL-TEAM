const request = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const app = require('../src/app');

jest.mock('../src/models/User', () => ({
  findById: jest.fn(),
  find: jest.fn(),
  findOne: jest.fn(),
}));
jest.mock('../src/models/ExitExamDecision', () => ({
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));
jest.mock('../src/models/GraduationPlan', () => ({
  findOne: jest.fn(),
  findOneAndUpdate: jest.fn(),
}));

const ADVISOR_ID = '64b0000000000000000000aa';
const STUDENT_ID = '64b0000000000000000000bb';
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
  const id = role === 'Advisor' ? ADVISOR_ID : STUDENT_ID;
  const token = jwt.sign({ id }, process.env.JWT_SECRET);
  return `Bearer ${token}`;
}

beforeEach(() => {
  process.env.JWT_SECRET = 'graduation-plans-test-secret';
  role = 'Advisor';
  User.findById.mockImplementation((id) => query({
    _id: id,
    role: String(id) === ADVISOR_ID ? role : 'Normal Student',
    isActive: true,
    tokenVersion: 0,
  }));
  User.findOne.mockImplementation(() => query(null));
  User.find.mockImplementation(() => query([]));
});

describe('advisor graduation-plan permissions', () => {
  it('does not expose plan generation to non-advisor roles', async () => {
    role = 'Coordinator';
    const response = await request(app)
      .post('/api/graduation-plans/mine/generate')
      .set('Authorization', authHeader());

    expect(response.status).toBe(403);
  });

  it('does not allow an advisor to generate a plan for another advisor’s student', async () => {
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

  it('does not allow an advisor to record an exit-exam result for another advisor’s student', async () => {
    const response = await request(app)
      .post(`/api/graduation-plans/${STUDENT_ID}/exit-exam`)
      .set('Authorization', authHeader())
      .send({ courseCode: 'CSEN 101', decision: 'Passed' });

    expect(response.status).toBe(404);
    expect(response.body.message).toBe('Assigned advising student not found');
  });
});
