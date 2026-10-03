const request = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const app = require('../src/app');

jest.mock('../src/models/User', () => ({ findById: jest.fn() }));

const USER_ID = '64b0000000000000000000aa';

// Works for await, .select() (used by protect) and .populate() (used by the controller)
const query = (doc) => {
  const q = { select: () => q, populate: () => q, then: (ok, fail) => Promise.resolve(doc).then(ok, fail) };
  return q;
};

const loginAs = (role, extra = {}) => {
  const user = { _id: USER_ID, fullName: 'Omar Hassan', role, isActive: true, ...extra };
  User.findById.mockImplementation(() => query(user));
  return `Bearer ${jwt.sign({ id: USER_ID }, process.env.JWT_SECRET)}`;
};

beforeEach(() => {
  process.env.JWT_SECRET = 'test-secret';
  jest.clearAllMocks();
});

describe('GET /api/my-advisor', () => {
  it('needs a login', async () => {
    const res = await request(app).get('/api/my-advisor');
    expect(res.statusCode).toBe(401);
  });

  it.each(['Normal Student', 'Advisor', 'Coordinator', 'Administrator'])('refuses a %s', async (role) => {
    const res = await request(app).get('/api/my-advisor').set('Authorization', loginAs(role));
    expect(res.statusCode).toBe(403);
  });

  it('returns only the name and GUC email of the assigned advisor', async () => {
    const advisor = {
      _id: 'a1', fullName: 'Dr. Laila Mansour', email: 'laila.mansour@guc.edu.eg', password: 'secret', role: 'Advisor',
    };
    const res = await request(app).get('/api/my-advisor')
      .set('Authorization', loginAs('Advising Student', { advisor }));
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ advisor: { fullName: 'Dr. Laila Mansour', email: 'laila.mansour@guc.edu.eg' } });
  });

  it('returns advisor: null when no advisor is assigned', async () => {
    const res = await request(app).get('/api/my-advisor')
      .set('Authorization', loginAs('Advising Student', { advisor: null }));
    expect(res.statusCode).toBe(200);
    expect(res.body).toEqual({ advisor: null });
  });

  it('looks up the signed-in student only', async () => {
    await request(app).get('/api/my-advisor').set('Authorization', loginAs('Advising Student', { advisor: null }));
    const lookedUp = User.findById.mock.calls.map(([id]) => String(id));
    expect(lookedUp.every((id) => id === USER_ID)).toBe(true);
  });
});