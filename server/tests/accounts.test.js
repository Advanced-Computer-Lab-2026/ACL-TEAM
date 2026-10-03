const request = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const app = require('../src/app');

jest.mock('../src/models/User', () => ({ findById: jest.fn(), findOne: jest.fn(), updateOne: jest.fn() }));

const ADMIN_ID = '64b0000000000000000000aa';
const STUDENT_ID = '64b0000000000000000000bb';

const student = () => ({
  _id: STUDENT_ID, fullName: 'Omar Hassan', email: 'omar.hassan@student.guc.edu.eg',
  role: 'Advising Student', isActive: true, studentId: '64-20001',
});

// protect() and the controller both call User.findById; works with or without .select()
const query = (doc) => {
  const q = Promise.resolve(doc);
  q.select = () => Promise.resolve(doc);
  return q;
};

let accounts;
const loginAs = (role) => {
  accounts = {
    [ADMIN_ID]: { _id: ADMIN_ID, fullName: 'Admin User', role, isActive: true },
    [STUDENT_ID]: student(),
  };
  User.findById.mockImplementation((id) => query(accounts[id] || null));
  return `Bearer ${jwt.sign({ id: ADMIN_ID }, process.env.JWT_SECRET)}`;
};

beforeEach(() => {
  process.env.JWT_SECRET = 'test-secret';
  jest.clearAllMocks();
});

describe('GET /api/users/:id/account', () => {
  it('finds an account by database id', async () => {
    const res = await request(app).get(`/api/users/${STUDENT_ID}/account`)
      .set('Authorization', loginAs('Administrator'));
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ fullName: 'Omar Hassan', isActive: true });
  });

  it('finds an account by student ID or email', async () => {
    const token = loginAs('Administrator');
    User.findOne.mockReturnValue(query(student()));

    await request(app).get('/api/users/64-20001/account').set('Authorization', token);
    expect(User.findOne).toHaveBeenLastCalledWith({ studentId: '64-20001' });

    await request(app).get('/api/users/Omar.Hassan@student.guc.edu.eg/account').set('Authorization', token);
    expect(User.findOne).toHaveBeenLastCalledWith({ email: 'omar.hassan@student.guc.edu.eg' });
  });

  it('returns 404 when nothing matches', async () => {
    const res = await request(app).get('/api/users/not-an-account/account')
      .set('Authorization', loginAs('Administrator'));
    expect(res.statusCode).toBe(404);
  });
});

describe('PATCH /api/users/:id/status', () => {
  it('deactivates an account without deleting it', async () => {
    const res = await request(app).patch(`/api/users/${STUDENT_ID}/status`)
      .set('Authorization', loginAs('Administrator')).send({ isActive: false });

    expect(res.statusCode).toBe(200);
    expect(res.body.account.isActive).toBe(false);
    expect(User.updateOne).toHaveBeenCalledWith({ _id: STUDENT_ID }, { $set: { isActive: false } });
  });

  it('reactivates an account', async () => {
    const token = loginAs('Administrator');
    accounts[STUDENT_ID].isActive = false;
    const res = await request(app).patch(`/api/users/${STUDENT_ID}/status`)
      .set('Authorization', token).send({ isActive: true });
    expect(res.statusCode).toBe(200);
    expect(res.body.account.isActive).toBe(true);
  });

  it('only allows Administrators', async () => {
    const res = await request(app).patch(`/api/users/${STUDENT_ID}/status`)
      .set('Authorization', loginAs('Coordinator')).send({ isActive: false });
    expect(res.statusCode).toBe(403);
    expect(User.updateOne).not.toHaveBeenCalled();
  });

  it('stops an Administrator deactivating their own account', async () => {
    const res = await request(app).patch(`/api/users/${ADMIN_ID}/status`)
      .set('Authorization', loginAs('Administrator')).send({ isActive: false });
    expect(res.statusCode).toBe(400);
    expect(User.updateOne).not.toHaveBeenCalled();
  });

  it('rejects a missing or non-boolean isActive', async () => {
    const res = await request(app).patch(`/api/users/${STUDENT_ID}/status`)
      .set('Authorization', loginAs('Administrator')).send({ isActive: 'no' });
    expect(res.statusCode).toBe(400);
  });
});
