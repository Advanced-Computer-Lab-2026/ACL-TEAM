const mongoose = require('mongoose');
const createDatabase = require('./helpers/reminderDatabase');
const request = require('supertest');
const jwt = require('jsonwebtoken');
process.env.JWT_SECRET = 'extra-hours-withdraw-tests';
// One cached mock per notifier, so the test sees the same function the controller calls.
jest.mock('../src/services/notificationService', () => {
  const fns = {};
  return new Proxy({}, { get: (_, name) => (fns[name] ||= jest.fn().mockResolvedValue([])) });
});
const app = require('../src/app');
const User = require('../src/models/User');
const ExtraHoursRequest = require('../src/models/ExtraHoursRequest');
const { notifyExtraHoursWithdrawn } = require('../src/services/notificationService');

// Req 96 - the Advisor withdraws an extra-hours request before the Coordinator decides it.
let mongo, advisor, other, coordinator, student;
const as = (actor) => ({ Authorization: `Bearer ${jwt.sign({ id: String(actor._id), tokenVersion: 0 }, process.env.JWT_SECRET)}` });
const withdraw = (id, actor = advisor, body = {}) => request(app).post(`/api/extra-hours-requests/${id}/withdraw`).set(as(actor)).send(body);
const create = (extra = {}) => ExtraHoursRequest.create({
  student: student._id, advisor: advisor._id, requestedHours: 3, totalCost: 2400,
  items: [{ course: new mongoose.Types.ObjectId(), code: 'CSEN 703', name: 'Algorithms', creditHours: 3 }],
  history: [{ action: 'Submitted', by: advisor._id }], ...extra,
});

beforeAll(async () => {
  mongo = await createDatabase({ replicaSet: true });
  await mongoose.connect(mongo.getUri());
}, 180000);
beforeEach(async () => {
  await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
  [advisor, other, coordinator] = await User.insertMany(['Advisor', 'Advisor', 'Coordinator'].map((role, i) => ({ role, fullName: `Staff ${i}`, email: `staff${i}@fixture.invalid`, password: 'fixture-hash' })));
  student = await User.create({ role: 'Advising Student', fullName: 'Student', email: 'student@fixture.invalid', password: 'fixture-hash', advisor: advisor._id, faculty: 'MET', major: 'CS', currentSemester: 9, gpa: 4 });
  notifyExtraHoursWithdrawn.mockClear();
});
afterAll(async () => { await mongoose.disconnect(); if (mongo) await mongo.stop(); });
jest.setTimeout(180000);

test('96 the requesting Advisor withdraws a pending request; the history and student are updated', async () => {
  const created = await create();
  const res = await withdraw(created._id, advisor, { note: 'Student dropped a course instead' });
  expect(res.status).toBe(200);
  expect(res.body.message).toBe(`${created.code} withdrawn. The Coordinator can no longer decide it.`);
  expect(res.body.request.decision.status).toBe('Withdrawn');
  const saved = await ExtraHoursRequest.findById(created._id).lean();
  expect(saved.decision).toMatchObject({ status: 'Withdrawn', note: 'Student dropped a course instead' });
  expect(saved.history.map((h) => h.action)).toEqual(['Submitted', 'Withdrawn']);
  expect(notifyExtraHoursWithdrawn).toHaveBeenCalledWith(expect.objectContaining({ fullName: 'Student', role: 'Advising Student' }),
    { requestedHours: 3, note: 'Student dropped a course instead' });
});

test('96 a withdrawn request can no longer be decided by the Coordinator', async () => {
  const created = await create();
  await withdraw(created._id);
  const res = await request(app).post(`/api/extra-hours-requests/${created._id}/decision`).set(as(coordinator)).send({ decision: 'Approved', note: 'ok' });
  expect(res.status).toBe(409);
  expect(res.body.message).toMatch(/withdrawn by the Advisor/);
});

test('96 approved, rejected and withdrawn requests cannot be withdrawn', async () => {
  const approved = await create({ decision: { status: 'Approved' }, settlement: { status: 'Awaiting Payment Choice' } });
  const res = await withdraw(approved._id);
  expect(res.status).toBe(409);
  expect(res.body.message).toMatch(/cancellation or refund flow/);
  for (const status of ['Rejected', 'Withdrawn']) {
    const done = await create({ decision: { status } });
    const again = await withdraw(done._id);
    expect(again.status).toBe(409);
    expect(again.body.message).toBe(`This request was already ${status.toLowerCase()} and cannot be withdrawn`);
  }
  expect((await ExtraHoursRequest.findById(approved._id).lean()).decision.status).toBe('Approved');
  expect(notifyExtraHoursWithdrawn).not.toHaveBeenCalled();
});

test('96 only the Advisor who made the request may withdraw it', async () => {
  const created = await create();
  expect((await withdraw(created._id, other)).status).toBe(404);
  expect((await withdraw(created._id, coordinator)).status).toBe(403);
  expect((await withdraw(created._id, student)).status).toBe(403);
  expect((await withdraw('not-an-id')).status).toBe(404);
  expect((await withdraw(created._id, advisor, { note: 'x'.repeat(1001) })).status).toBe(400);
  expect((await ExtraHoursRequest.findById(created._id).lean()).decision.status).toBe('Pending');
});
