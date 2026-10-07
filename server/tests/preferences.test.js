const request = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const Term = require('../src/models/Term');
const SchedulingPreference = require('../src/models/SchedulingPreference');
const app = require('../src/app');

jest.mock('../src/models/User', () => ({ findById: jest.fn(), findOne: jest.fn() }));
jest.mock('../src/models/Term', () => ({ findOne: jest.fn() }));
jest.mock('../src/models/SchedulingPreference', () => ({ findOne: jest.fn(), findOneAndUpdate: jest.fn() }));

const USER_ID = '64b0000000000000000000aa';
const STUDENT_ID = '64b0000000000000000000bb';

// Works for await and for .select() / .sort() / .lean() chains
const query = (doc) => {
  const q = { select: () => q, sort: () => q, lean: () => q, then: (ok, fail) => Promise.resolve(doc).then(ok, fail) };
  return q;
};

const DAY = 24 * 60 * 60 * 1000;
let caller, student, saved, upcomingTerm, latestTerm;

const loginAs = (role) => {
  caller = { _id: USER_ID, fullName: 'Caller', role, isActive: true };
  User.findById.mockImplementation((id) => query(String(id) === USER_ID ? caller : student));
  User.findOne.mockImplementation((f) => query(
    (f.studentId && f.studentId === student.studentId) || (f.email && f.email === student.email) ? student : null));
  Term.findOne.mockImplementation((f) => query(f.advisingDeadline && f.advisingDeadline.$gte ? upcomingTerm : latestTerm));
  SchedulingPreference.findOne.mockImplementation(() => query(saved));
  SchedulingPreference.findOneAndUpdate.mockImplementation((filter, update) => query({
    student: filter.student, ...update.$set, updatedAt: '2026-10-05T10:00:00.000Z',
  }));
  return `Bearer ${jwt.sign({ id: USER_ID }, process.env.JWT_SECRET)}`;
};

beforeEach(() => {
  process.env.JWT_SECRET = 'test-secret';
  jest.clearAllMocks();
  student = { _id: STUDENT_ID, studentId: '64-20001', fullName: 'Omar Hassan', email: 'omar@student.guc.edu.eg', role: 'Advising Student' };
  saved = null;
  upcomingTerm = { advisingDeadline: new Date(Date.now() + 7 * DAY) }; // deadline next week
  latestTerm = null;
});

const put = (body, token) => request(app).put('/api/preferences/me').set('Authorization', token).send(body);

describe('access', () => {
  it('needs a login', async () => {
    expect((await request(app).get('/api/preferences/me')).statusCode).toBe(401);
  });

  it.each(['Normal Student', 'Advisor', 'Coordinator', 'Administrator'])('%s cannot use /me', async (role) => {
    const res = await request(app).get('/api/preferences/me').set('Authorization', loginAs(role));
    expect(res.statusCode).toBe(403);
  });

  it.each(['Advising Student', 'Normal Student', 'Administrator'])('%s cannot view another student', async (role) => {
    const res = await request(app).get('/api/preferences/student/64-20001').set('Authorization', loginAs(role));
    expect(res.statusCode).toBe(403);
  });
});

describe('Req 57 - student', () => {
  it('returns no preferences and an open deadline for a new student', async () => {
    const res = await request(app).get('/api/preferences/me').set('Authorization', loginAs('Advising Student'));
    expect(res.statusCode).toBe(200);
    expect(res.body.preferences).toBeNull();
    expect(res.body.deadline.open).toBe(true);
  });

  it('saves ranked preferences in the order sent, trimming the note', async () => {
    const items = [
      { type: 'dayOff', day: 'Saturday' },
      { type: 'avoidedTime', start: '08:30', end: '10:00', day: 'Sunday' },
      { type: 'preferredGroup', courseCode: 'CSEN 301', groupType: 'tutorial', groupNumber: '5' },
      { type: 'preferredTime', start: '12:00', end: '15:00' },
    ];
    const res = await put({ items, note: '  I commute from far away  ' }, loginAs('Advising Student'));
    expect(res.statusCode).toBe(200);
    const [filter, update, options] = SchedulingPreference.findOneAndUpdate.mock.calls[0];
    expect(filter).toEqual({ student: USER_ID });
    expect(update.$set.items).toEqual(items); // same order = same priority
    expect(update.$set.note).toBe('I commute from far away');
    expect(options.upsert).toBe(true);
    expect(res.body.preferences.items).toHaveLength(4);
    expect(res.body.preferences.updatedAt).toBeDefined();
  });

  it('drops unknown fields', async () => {
    await put({ items: [{ type: 'preferredDay', day: 'Monday', evil: 'x', isAdmin: true }] }, loginAs('Advising Student'));
    expect(SchedulingPreference.findOneAndUpdate.mock.calls[0][1].$set.items).toEqual([{ type: 'preferredDay', day: 'Monday' }]);
  });

  it('accepts an empty list (no preferences is allowed)', async () => {
    expect((await put({ items: [] }, loginAs('Advising Student'))).statusCode).toBe(200);
  });

  it.each([
    ['items is not a list', { items: 'Monday' }],
    ['unknown type', { items: [{ type: 'wish', day: 'Monday' }] }],
    ['invalid day', { items: [{ type: 'dayOff', day: 'Friday' }] }],
    ['bad time format', { items: [{ type: 'avoidedTime', start: '8am', end: '10:00' }] }],
    ['start after end', { items: [{ type: 'preferredTime', start: '12:00', end: '10:00' }] }],
    ['group without number', { items: [{ type: 'preferredGroup', courseCode: 'CSEN 301' }] }],
    ['duplicate', { items: [{ type: 'dayOff', day: 'Monday' }, { type: 'dayOff', day: 'Monday' }] }],
    ['preferred and avoided day', { items: [{ type: 'preferredDay', day: 'Monday' }, { type: 'avoidedDay', day: 'Monday' }] }],
    ['too many', { items: Array.from({ length: 31 }, (_, i) => ({ type: 'preferredGroup', groupNumber: String(i) })) }],
    ['note too long', { items: [], note: 'x'.repeat(501) }],
  ])('rejects %s', async (_name, body) => {
    const res = await put(body, loginAs('Advising Student'));
    expect(res.statusCode).toBe(400);
    expect(SchedulingPreference.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('blocks changes after the advising deadline', async () => {
    upcomingTerm = null;
    latestTerm = { advisingDeadline: new Date(Date.now() - 3 * DAY) };
    const res = await put({ items: [] }, loginAs('Advising Student'));
    expect(res.statusCode).toBe(403);
    expect(SchedulingPreference.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('still allows changes on the deadline day itself (a plain date counts to end of day)', async () => {
    const today = new Date();
    upcomingTerm = { advisingDeadline: new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate())) };
    expect((await put({ items: [] }, loginAs('Advising Student'))).statusCode).toBe(200);
  });

  it('stays open when no term has an advising deadline', async () => {
    upcomingTerm = null;
    latestTerm = null;
    expect((await put({ items: [] }, loginAs('Advising Student'))).statusCode).toBe(200);
  });
});

describe('Req 58 - advisor / coordinator', () => {
  it.each(['Advisor', 'Coordinator'])('%s sees the latest preferences with their order and update time', async (role) => {
    saved = { items: [{ type: 'dayOff', day: 'Saturday' }, { type: 'preferredDay', day: 'Tuesday' }], note: 'Hi', updatedAt: '2026-10-05T09:00:00.000Z' };
    const res = await request(app).get('/api/preferences/student/64-20001').set('Authorization', loginAs(role));
    expect(res.statusCode).toBe(200);
    expect(res.body.student).toMatchObject({ fullName: 'Omar Hassan', studentId: '64-20001' });
    expect(res.body.preferences.items.map((i) => i.type)).toEqual(['dayOff', 'preferredDay']);
    expect(res.body.preferences).toMatchObject({ note: 'Hi', updatedAt: '2026-10-05T09:00:00.000Z' });
  });

  it('returns preferences: null for a student who submitted none', async () => {
    const res = await request(app).get(`/api/preferences/student/${STUDENT_ID}`).set('Authorization', loginAs('Advisor'));
    expect(res.statusCode).toBe(200);
    expect(res.body.preferences).toBeNull();
  });

  it('returns 404 for an unknown student or a non-advising student', async () => {
    const token = loginAs('Coordinator');
    expect((await request(app).get('/api/preferences/student/64-99999').set('Authorization', token)).statusCode).toBe(404);
    student.role = 'Normal Student';
    expect((await request(app).get('/api/preferences/student/64-20001').set('Authorization', token)).statusCode).toBe(404);
  });
});