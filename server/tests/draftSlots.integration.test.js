const mongoose = require('mongoose');
const createDatabase = require('./helpers/reminderDatabase');
const request = require('supertest');
const jwt = require('jsonwebtoken');
process.env.JWT_SECRET = 'draft-slot-tests';
jest.mock('../src/services/notificationService', () => new Proxy({}, { get: () => jest.fn().mockResolvedValue([]) }));
const app = require('../src/app');
const User = require('../src/models/User');
const Course = require('../src/models/Course');
const Term = require('../src/models/Term');
const Offering = require('../src/models/CourseOffering');
const Draft = require('../src/models/AdvisingScheduleDraft');

// Reqs 76-78 - assign, change and remove a draft's lecture, tutorial and lab slots.
let mongo, student, second, advisor, coordinator, other, term, a, b, offeringA, offeringB;
const api = (method, path, actor, body) => request(app)[method](`/api/${path}`)
  .set('Authorization', `Bearer ${jwt.sign({ id: String(actor._id), tokenVersion: 0 }, process.env.JWT_SECRET)}`).send(body);
const save = (assignments, actor = advisor, target = student) => api('put', `students/${target._id}/draft-schedule/slots`, actor, { assignments });
const slot = (type, groupNumber, day, extra = {}) => ({ type, groupNumber, day, startTime: '08:15', endTime: '09:45', room: 'A', maxCapacity: 5, assignedCount: 0, ...extra });
const entry = (c) => ({ course: c._id, courseCode: c.code, courseName: c.name, category: c.type, creditHours: c.creditHours });
const ids = (offering, ...indexes) => indexes.map((i) => String(offering.slots[i]._id));
const counts = async (offering) => (await Offering.findById(offering._id).lean()).slots.map((s) => s.assignedCount);
const assigned = async (target = student) => (await Draft.findOne({ student: target._id }).lean()).courses.map((c) => c.assignedSlots.map(String));

beforeAll(async () => {
  mongo = await createDatabase({ replicaSet: true });
  await mongoose.connect(mongo.getUri());
}, 180000);
beforeEach(async () => {
  await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
  [advisor, coordinator, other] = await User.insertMany(['Advisor', 'Coordinator', 'Advisor'].map((role, i) => ({ role, fullName: `Staff ${i}`, email: `staff${i}@fixture.invalid`, password: 'fixture-hash' })));
  [student, second] = await User.insertMany([1, 2].map((n) => ({ role: 'Advising Student', fullName: `Student ${n}`, email: `student${n}@fixture.invalid`, password: 'fixture-hash', advisor: advisor._id, faculty: 'MET', major: 'CS', currentSemester: 5, gpa: 4 })));
  const now = Date.now();
  term = await Term.create({ name: 'Winter', academicYear: '2026/2027', termStart: new Date(now + 86400000), termEnd: new Date(now + 86400000 * 90), teachingStart: new Date(now + 86400000), teachingEnd: new Date(now + 86400000 * 80), advisingDeadline: new Date(now + 86400000), swapDeadline: new Date(now + 86400000) });
  a = await Course.create({ code: 'CSEN 501', name: 'Software', creditHours: 6, type: 'core', majors: ['CS'] });
  b = await Course.create({ code: 'CSEN 502', name: 'Theory', creditHours: 4, type: 'core', majors: ['CS'] });
  // A: lecture groups 1 (Sunday) and 2 (Monday), tutorial group 1 (Tuesday).  B: lecture group 1 clashes with A's lecture 1.
  offeringA = await Offering.create({ term: term._id, course: a._id, published: true, slots: [slot('Lecture', 1, 'Sunday'), slot('Lecture', 2, 'Monday'), slot('Tutorial', 1, 'Tuesday')] });
  offeringB = await Offering.create({ term: term._id, course: b._id, published: true, slots: [slot('Lecture', 1, 'Sunday'), slot('Lecture', 2, 'Wednesday', { maxCapacity: 1 })] });
  for (const s of [student, second]) await Draft.create({ student: s._id, advisor: advisor._id, term: term._id, status: 'Draft', courses: [entry(a), entry(b)] });
});
afterAll(async () => { await mongoose.disconnect(); if (mongo) await mongo.stop(); });
jest.setTimeout(180000);

test('76 assigns lecture and tutorial slots, reserves the seats and returns them', async () => {
  const res = await save([{ courseCode: a.code, slotIds: ids(offeringA, 0, 2) }, { courseCode: b.code, slotIds: ids(offeringB, 1) }]);
  expect(res.status).toBe(200);
  expect(res.body.message).toBe('Slot assignments saved.');
  expect(res.body.draft.courses.map((c) => c.assignedSlots)).toEqual([ids(offeringA, 0, 2), ids(offeringB, 1)]);
  expect(await counts(offeringA)).toEqual([1, 0, 1]);
  expect(await counts(offeringB)).toEqual([0, 1]);
  expect(res.body.draft.courses[0].slots[0].remainingCapacity).toBe(4);
});

test('77 changes a slot: the old seat is released and the new one reserved', async () => {
  await save([{ courseCode: a.code, slotIds: ids(offeringA, 0, 2) }]);
  const res = await save([{ courseCode: a.code, slotIds: ids(offeringA, 1, 2) }], coordinator);
  expect(res.status).toBe(200);
  expect(await assigned()).toEqual([ids(offeringA, 1, 2), []]);
  expect(await counts(offeringA)).toEqual([0, 1, 1]);
});

test('78 removes assigned slots and frees their seats; courses left out keep theirs', async () => {
  await save([{ courseCode: a.code, slotIds: ids(offeringA, 0, 2) }, { courseCode: b.code, slotIds: ids(offeringB, 1) }]);
  const res = await save([{ courseCode: a.code, slotIds: [] }]);
  expect(res.status).toBe(200);
  expect(await assigned()).toEqual([[], ids(offeringB, 1)]);
  expect(await counts(offeringA)).toEqual([0, 0, 0]);
  expect(await counts(offeringB)).toEqual([0, 1]);
});

test('76-78 refuse overlapping slots and save nothing', async () => {
  const res = await save([{ courseCode: a.code, slotIds: ids(offeringA, 0) }, { courseCode: b.code, slotIds: ids(offeringB, 0) }]);
  expect(res.status).toBe(409);
  expect(res.body.message).toMatch(/overlap on Sunday/);
  expect(await assigned()).toEqual([[], []]);
  expect(await counts(offeringA)).toEqual([0, 0, 0]);
});

test('76 the final seat goes to only one student, including when two saves race', async () => {
  const first = await save([{ courseCode: b.code, slotIds: ids(offeringB, 1) }]);
  expect(first.status).toBe(200);
  const full = await save([{ courseCode: b.code, slotIds: ids(offeringB, 1) }], advisor, second);
  expect(full.status).toBe(409);
  expect(full.body.message).toMatch(/is full/);
  expect(await assigned(second)).toEqual([[], []]);

  await save([{ courseCode: b.code, slotIds: [] }]);
  const race = await Promise.all([student, second].map((target) => save([{ courseCode: b.code, slotIds: ids(offeringB, 1) }], advisor, target)));
  expect(race.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await counts(offeringB)).toEqual([0, 1]);
});

test('76-78 validate the request, the course, the slot, the role and the schedule state', async () => {
  expect((await save('nope')).status).toBe(400);
  expect((await save([{ courseCode: 'CSEN 999', slotIds: [] }])).status).toBe(400);
  expect((await save([{ courseCode: a.code, slotIds: ids(offeringB, 0) }])).status).toBe(400); // another course's slot
  expect((await save([{ courseCode: a.code, slotIds: ids(offeringA, 0) }], other)).status).toBe(404); // not this advisor's student
  expect((await save([{ courseCode: a.code, slotIds: ids(offeringA, 0) }], student)).status).toBe(403);
  await Draft.updateOne({ student: student._id }, { status: 'Processed' });
  expect((await save([{ courseCode: a.code, slotIds: ids(offeringA, 0) }])).status).toBe(409);
  expect(await counts(offeringA)).toEqual([0, 0, 0]);
});

test('72 removing a course from the draft releases its reserved seats', async () => {
  await save([{ courseCode: b.code, slotIds: ids(offeringB, 1) }]);
  await Draft.updateOne({ student: student._id }, { mandatorySelectedAt: new Date() });
  const res = await api('delete', `students/${student._id}/draft-schedule/courses/${encodeURIComponent(b.code)}`, advisor);
  expect(res.status).toBe(200);
  expect(await counts(offeringB)).toEqual([0, 0]);
});
