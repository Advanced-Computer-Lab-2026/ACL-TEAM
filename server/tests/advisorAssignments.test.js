const request = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const AdvisingSystemAdvisor = require('../src/models/AdvisingSystemAdvisor');
const app = require('../src/app');

jest.mock('../src/models/User', () => ({ findById: jest.fn(), findOne: jest.fn(), updateOne: jest.fn() }));
jest.mock('../src/models/AdvisingSystemAdvisor', () => ({ findOne: jest.fn() }));

const COORD_ID = '64b0000000000000000000aa';
const STUDENT_ID = '64b0000000000000000000bb';
const OLD_ID = '64b0000000000000000000cc';
const NEW_ID = '64b0000000000000000000dd';

// Works for await, .select() (used by protect) and .populate() (used by the controller)
const query = (doc) => {
  const q = { select: () => q, populate: () => q, then: (ok, fail) => Promise.resolve(doc).then(ok, fail) };
  return q;
};

let db;
const reset = (coordinatorRole = 'Coordinator') => {
  db = {
    coordinator: { _id: COORD_ID, fullName: 'Coord', role: coordinatorRole, isActive: true },
    student: {
      _id: STUDENT_ID, fullName: 'Omar Hassan', studentId: '64-20001', role: 'Advising Student',
      email: 'omar.hassan@student.guc.edu.eg', advisor: { _id: OLD_ID, fullName: 'Dr. Old', email: 'old@guc.edu.eg' },
      advisorHistory: [],
    },
    newAdvisor: { _id: NEW_ID, fullName: 'Dr. New', email: 'new@guc.edu.eg', role: 'Advisor', isActive: true },
    membership: { advisor: NEW_ID, inAdvisingSystem: true },
  };
  User.findById.mockImplementation((id) =>
    query({ [COORD_ID]: db.coordinator, [STUDENT_ID]: db.student }[String(id)] || null));
  User.findOne.mockImplementation((filter) => {
    if (filter.studentId) return query(filter.studentId === db.student.studentId ? db.student : null);
    if (filter.email && filter.role === 'Advisor') return query(filter.email === db.newAdvisor.email ? db.newAdvisor : null);
    if (filter.email) return query(filter.email === db.student.email ? db.student : null);
    return query(null);
  });
  AdvisingSystemAdvisor.findOne.mockImplementation(() => Promise.resolve(db.membership));
  User.updateOne.mockResolvedValue({ modifiedCount: 1 });
};
const token = () => `Bearer ${jwt.sign({ id: COORD_ID }, process.env.JWT_SECRET)}`;

beforeEach(() => {
  process.env.JWT_SECRET = 'test-secret';
  jest.clearAllMocks();
  reset();
});

describe('access', () => {
  it('needs a login', async () => {
    const res = await request(app).get('/api/advisor-assignments/64-20001');
    expect(res.statusCode).toBe(401);
  });

  it.each(['Administrator', 'Advisor', 'Advising Student'])('refuses a %s', async (role) => {
    reset(role);
    const res = await request(app).patch('/api/advisor-assignments/64-20001')
      .set('Authorization', token()).send({ advisorEmail: 'new@guc.edu.eg' });
    expect(res.statusCode).toBe(403);
    expect(User.updateOne).not.toHaveBeenCalled();
  });
});

describe('GET /api/advisor-assignments/:student', () => {
  it('returns the student, current advisor and history', async () => {
    const res = await request(app).get('/api/advisor-assignments/64-20001').set('Authorization', token());
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ fullName: 'Omar Hassan', advisor: { fullName: 'Dr. Old' }, history: [] });
  });

  it('finds a student by GUC email too', async () => {
    const res = await request(app).get('/api/advisor-assignments/omar.hassan@student.guc.edu.eg')
      .set('Authorization', token());
    expect(res.statusCode).toBe(200);
  });

  it('returns 404 for an unknown student', async () => {
    const res = await request(app).get('/api/advisor-assignments/64-99999').set('Authorization', token());
    expect(res.statusCode).toBe(404);
  });

  it('returns 404 when the user is not an advising student', async () => {
    db.student.role = 'Normal Student';
    const res = await request(app).get('/api/advisor-assignments/64-20001').set('Authorization', token());
    expect(res.statusCode).toBe(404);
  });
});

describe('PATCH /api/advisor-assignments/:student', () => {
  const assign = (body = { advisorEmail: 'new@guc.edu.eg' }) =>
    request(app).patch('/api/advisor-assignments/64-20001').set('Authorization', token()).send(body);

  it('reassigns, changing only the advisor and recording the history', async () => {
    const res = await assign();
    expect(res.statusCode).toBe(200);
    expect(res.body.message).toContain('Dr. Old');
    expect(res.body.message).toContain('Dr. New');

    const [filter, update] = User.updateOne.mock.calls[0];
    expect(filter).toEqual({ _id: STUDENT_ID, advisor: OLD_ID });
    expect(Object.keys(update.$set)).toEqual(['advisor']); // nothing else is touched
    expect(update.$set.advisor).toBe(NEW_ID);
    expect(update.$push.advisorHistory).toMatchObject({ from: OLD_ID, to: NEW_ID, changedBy: COORD_ID });
  });

  it('assigns a first advisor to a student who has none', async () => {
    db.student.advisor = null;
    const res = await assign();
    expect(res.statusCode).toBe(200);
    expect(User.updateOne.mock.calls[0][0]).toEqual({ _id: STUDENT_ID, advisor: null });
  });

  it('requires an advisor email', async () => {
    expect((await assign({})).statusCode).toBe(400);
  });

  it('returns 404 for an unknown student', async () => {
    const res = await request(app).patch('/api/advisor-assignments/64-99999')
      .set('Authorization', token()).send({ advisorEmail: 'new@guc.edu.eg' });
    expect(res.statusCode).toBe(404);
  });

  it('returns 404 for an unknown advisor email', async () => {
    expect((await assign({ advisorEmail: 'nobody@guc.edu.eg' })).statusCode).toBe(404);
  });

  it('refuses a deactivated advisor', async () => {
    db.newAdvisor.isActive = false;
    expect((await assign()).statusCode).toBe(400);
    expect(User.updateOne).not.toHaveBeenCalled();
  });

  it('refuses an advisor who is not in the advising system', async () => {
    db.membership = null;
    expect((await assign()).statusCode).toBe(400);
    expect(User.updateOne).not.toHaveBeenCalled();
  });

  it('refuses assigning the advisor the student already has', async () => {
    db.student.advisor = { _id: NEW_ID, fullName: 'Dr. New', email: 'new@guc.edu.eg' };
    expect((await assign()).statusCode).toBe(409);
    expect(User.updateOne).not.toHaveBeenCalled();
  });

  it('returns 409 if someone else changed the student first', async () => {
    User.updateOne.mockResolvedValue({ modifiedCount: 0 });
    expect((await assign()).statusCode).toBe(409);
  });
});