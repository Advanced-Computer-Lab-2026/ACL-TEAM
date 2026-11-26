const mongoose = require('mongoose');
const { MongoMemoryReplSet } = require('mongodb-memory-server');
const request = require('supertest');
const jwt = require('jsonwebtoken');
process.env.JWT_SECRET = 'isolated-schedule-request-tests';
jest.mock('../src/services/notificationService', () => new Proxy({}, { get: () => jest.fn().mockResolvedValue([]) }));
const app = require('../src/app');
const User = require('../src/models/User');
const Course = require('../src/models/Course');
const Offering = require('../src/models/CourseOffering');
const Registration = require('../src/models/CourseRegistration');
const Term = require('../src/models/Term');
const Group = require('../src/models/StandardScheduleGroup');
const Draft = require('../src/models/AdvisingScheduleDraft');
const Swap = require('../src/models/ScheduleSwapRequest');
const SlotRequest = require('../src/models/SlotChangeRequest');
let mongo, f;
const auth = (user) => ({ Authorization: `Bearer ${jwt.sign({ id: String(user._id), tokenVersion: 0 }, process.env.JWT_SECRET)}` });
const api = (method, url, user, body) => request(app)[method](`/api/${url}`).set(auth(user)).send(body);
async function user(name, role, fields = {}) {
  return User.create({ fullName: name, email: `${name.replaceAll(' ', '')}@fixture.invalid`, password: 'Fixture123!', role, major: 'CS', currentSemester: 3, ...fields });
}
async function fixture() {
  const now = Date.now();
  const term = await Term.create({ name: 'Winter', academicYear: '2026/2027', termStart: new Date(now - 86400000), termEnd: new Date(now + 86400000 * 30),
    teachingStart: new Date(now - 86400000), teachingEnd: new Date(now + 86400000 * 20), advisingDeadline: new Date(now + 86400000 * 3), swapDeadline: new Date(now + 86400000 * 3) });
  const course = await Course.create({ code: 'CSEN 301', name: 'Software', creditHours: 6, type: 'core' });
  const offering = await Offering.create({ course: course._id, term: term._id, published: true, slots: [
    { type: 'Lecture', groupNumber: 1, day: 'Sunday', startTime: '08:15', endTime: '09:45', room: 'A', maxCapacity: 10, assignedCount: 4 },
    { type: 'Lecture', groupNumber: 2, day: 'Monday', startTime: '08:15', endTime: '09:45', room: 'B', maxCapacity: 10, assignedCount: 1 },
    { type: 'Lecture', groupNumber: 3, day: 'Tuesday', startTime: '08:15', endTime: '09:45', room: 'C', maxCapacity: 1, assignedCount: 0 },
  ] });
  const groups = await Group.create([1, 2, 3].map((n) => ({ term: term._id, major: 'CS', semester: 3, name: `Group ${n}`, groupNumber: n, published: true,
    courses: [{ offering: offering._id, slotIds: [offering.slots[n - 1]._id] }] })));
  const a = await user('Alice', 'Normal Student', { standardScheduleGroup: groups[0]._id, studyGroup: groups[0].name, scheduleStatus: 'Processed' });
  const b = await user('Bob', 'Normal Student', { standardScheduleGroup: groups[1]._id, studyGroup: groups[1].name, scheduleStatus: 'Processed' });
  const c = await user('Charlie', 'Normal Student', { standardScheduleGroup: groups[1]._id, studyGroup: groups[1].name, scheduleStatus: 'Processed' });
  for (const [s, i] of [[a, 0], [b, 1], [c, 1]]) await Registration.create({ student: s._id, term: term._id, offering: offering._id, assignedSlots: [offering.slots[i]._id], standardScheduleGroup: groups[i]._id });
  const advisor = await user('Advisor', 'Advisor'); const other = await user('Other Advisor', 'Advisor'); const coordinator = await user('Coordinator', 'Coordinator');
  const student = await user('Dina', 'Advising Student', { advisor: advisor._id, studentId: '55-12345' });
  const draft = await Draft.create({ student: student._id, advisor: advisor._id, term: term._id, status: 'Ready for Student Review', courses: [
    { course: course._id, courseCode: course.code, courseName: course.name, category: 'core', creditHours: 6, assignedSlots: [offering.slots[0]._id] },
  ] });
  return { term, course, offering, groups, a, b, c, advisor, other, coordinator, student, draft };
}
async function submitSwap() { return api('post', 'schedule-swaps', f.a, { desiredGroupIds: [String(f.groups[1]._id), String(f.groups[2]._id)] }); }
async function submitSlot() { return api('post', 'schedules/slot-change-requests', f.student, { courseCode: f.course.code, currentSlotId: String(f.offering.slots[0]._id), preferenceNote: 'Prefer Tuesday' }); }
beforeAll(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
  await mongoose.connect(mongo.getUri());
  await Promise.all([Swap.init(), SlotRequest.init(), User.init(), Course.init(), Registration.init(), Group.init(), Offering.init(), Term.init()]);
}, 180000);
beforeEach(async () => { await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({}))); f = await fixture(); });
afterAll(async () => { await mongoose.disconnect(); if (mongo) await mongo.stop(); });
jest.setTimeout(180000);

test('35 accepts multiple groups, derives original schedule and rejects a second active request', async () => {
  const result = await submitSwap(); expect(result.status).toBe(201); expect(result.body.request.sourceGroupName).toBe('Group 1');
  expect(result.body.request.desiredGroups).toHaveLength(2); expect((await submitSwap()).status).toBe(409);
});
test('35 rejects current group and deadlines', async () => {
  expect((await api('post', 'schedule-swaps', f.a, { desiredGroupIds: [String(f.groups[0]._id)] })).status).toBe(400);
  await Term.updateOne({ _id: f.term._id }, { swapDeadline: new Date(Date.now() - 86400000) }); expect((await submitSwap()).status).toBe(403);
});
test('36 lists anonymous eligible requests with the complete timetable', async () => {
  await submitSwap(); const r = await api('get', 'schedule-swaps/requests', f.b);
  expect(r.status).toBe(200); expect(r.body.requests).toHaveLength(1); expect(r.body.requests[0].courses[0].schedule.lecture).toHaveLength(1);
  expect(JSON.stringify(r.body)).not.toMatch(/Alice|fixture.invalid|registrationId|"student"/);
});
test('36 hides requests with mismatched registered subjects or unprocessed schedules', async () => {
  await submitSwap(); await Registration.deleteMany({ student: f.b._id });
  expect((await api('get', 'schedule-swaps/requests', f.b)).status).toBe(409);
  await User.updateOne({ _id: f.c._id }, { scheduleStatus: 'Draft' }); expect((await api('get', 'schedule-swaps/requests', f.c)).status).toBe(409);
});
test('37 exchanges actual slots and groups without changing subjects or occupancy', async () => {
  const row = (await submitSwap()).body.request; const before = await Offering.findById(f.offering._id).lean();
  expect((await api('patch', `schedule-swaps/${row._id}/complete`, f.b)).status).toBe(200);
  expect(String((await Registration.findOne({ student: f.a._id })).assignedSlots[0])).toBe(String(f.offering.slots[1]._id));
  expect(String((await Registration.findOne({ student: f.b._id })).assignedSlots[0])).toBe(String(f.offering.slots[0]._id));
  expect((await Offering.findById(f.offering._id).lean()).slots).toEqual(before.slots);
  expect((await Registration.find({ offering: f.offering._id })).length).toBe(3);
});
test('37 only one competing acceptance succeeds', async () => {
  const row = (await submitSwap()).body.request;
  const results = await Promise.all([f.b, f.c].map((s) => api('patch', `schedule-swaps/${row._id}/complete`, s)));
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
});
test('37 detects changed requester schedule and keeps both assignments untouched', async () => {
  const row = (await submitSwap()).body.request;
  await Registration.updateOne({ student: f.a._id }, { assignedSlots: [f.offering.slots[2]._id] });
  expect((await api('patch', `schedule-swaps/${row._id}/complete`, f.b)).status).toBe(409);
  expect((await Swap.findById(row._id)).status).toBe('Open');
  expect(String((await Registration.findOne({ student: f.b._id })).assignedSlots[0])).toBe(String(f.offering.slots[1]._id));
});
test('38 both participants see completed history', async () => {
  const row = (await submitSwap()).body.request; await api('patch', `schedule-swaps/${row._id}/complete`, f.b);
  for (const s of [f.a, f.b]) expect((await api('get', 'schedule-swaps/history', s)).body.requests[0].status).toBe('Completed');
});
test('39 only owner can withdraw once; expired requests cannot be withdrawn', async () => {
  const row = (await submitSwap()).body.request;
  expect((await api('patch', `schedule-swaps/${row._id}/withdraw`, f.b)).status).toBe(409);
  expect((await api('patch', `schedule-swaps/${row._id}/withdraw`, f.a)).status).toBe(200);
  expect((await api('patch', `schedule-swaps/${row._id}/withdraw`, f.a)).status).toBe(409);
  const next = (await submitSwap()).body.request; await Term.updateOne({ _id: f.term._id }, { swapDeadline: new Date(Date.now() - 86400000) });
  expect((await api('get', 'schedule-swaps/history', f.a)).body.requests[0].status).toBe('Expired');
  expect((await api('patch', `schedule-swaps/${next._id}/withdraw`, f.a)).status).toBe(409);
});
test('40 derives course/component/current slot and accepts optional preference without changing assignment', async () => {
  const r = await submitSlot(); expect(r.status).toBe(201); expect(r.body.request.fromGroupNumber).toBe(1); expect(r.body.request.toGroupNumber).toBeNull();
  expect((await Draft.findById(f.draft._id)).courses[0].assignedSlots.map(String)).toEqual([String(f.offering.slots[0]._id)]);
  expect((await submitSlot()).status).toBe(409);
});
test('40 blocks unready, processed, incomplete and late drafts', async () => {
  for (const status of ['Draft', 'Processed']) { await Draft.updateOne({ _id: f.draft._id }, { status }); expect((await submitSlot()).status).toBe(409); }
  await Draft.updateOne({ _id: f.draft._id }, { status: 'Ready for Student Review', 'courses.0.assignedSlots': [] }); expect((await submitSlot()).status).toBe(409);
  await Draft.updateOne({ _id: f.draft._id }, { 'courses.0.assignedSlots': [f.offering.slots[0]._id] });
  await Term.updateOne({ _id: f.term._id }, { advisingDeadline: new Date(Date.now() - 86400000) }); expect((await submitSlot()).status).toBe(403);
});

test.each(['Lecture', 'Tutorial', 'Lab'])('40 accepts an assigned %s without a preference and never assigns a destination', async (type) => {
  await Offering.updateOne({ _id: f.offering._id }, { $set: { 'slots.0.type': type, 'slots.1.type': type, 'slots.2.type': type } });
  const before = await Offering.findById(f.offering._id).lean();
  const result = await api('post', 'schedules/slot-change-requests', f.student, {
    courseCode: f.course.code, currentSlotId: String(f.offering.slots[0]._id),
  });
  expect(result.status).toBe(201);
  expect(result.body.request).toMatchObject({ status: 'Pending', slotType: type, reason: '', toGroupNumber: null });
  expect(result.body.request.replacementSlot).toBeUndefined();
  expect((await Offering.findById(f.offering._id).lean()).slots).toEqual(before.slots);
  expect((await Draft.findById(f.draft._id)).courses[0].assignedSlots.map(String)).toEqual([String(f.offering.slots[0]._id)]);
});

test('40 rejects unassigned sessions, mismatched courses and invalid preference notes', async () => {
  const body = { courseCode: f.course.code, currentSlotId: String(f.offering.slots[0]._id) };
  for (const change of [
    { currentSlotId: String(f.offering.slots[1]._id) },
    { courseCode: 'OTHER 101' }, { preferenceNote: 42 }, { preferenceNote: 'x'.repeat(1001) },
  ]) expect((await api('post', 'schedules/slot-change-requests', f.student, { ...body, ...change })).status).toBe(400);
  expect(await SlotRequest.countDocuments()).toBe(0);
});

test('40 blocks a processed timestamp even if the status still says ready', async () => {
  await Draft.updateOne({ _id: f.draft._id }, { processedAt: new Date() });
  expect((await submitSlot()).status).toBe(409);
  expect(await SlotRequest.countDocuments()).toBe(0);
});

test('40 only advising students may submit and client-supplied decisions cannot change the schedule', async () => {
  const body = { courseCode: f.course.code, currentSlotId: String(f.offering.slots[0]._id) };
  for (const actor of [f.a, f.advisor, f.coordinator]) {
    expect((await api('post', 'schedules/slot-change-requests', actor, body)).status).toBe(403);
  }
  const result = await api('post', 'schedules/slot-change-requests', f.student, {
    ...body, status: 'Approved', replacementSlotId: String(f.offering.slots[1]._id), toGroupNumber: 2,
  });
  expect(result.status).toBe(201);
  expect(result.body.request).toMatchObject({ status: 'Pending', toGroupNumber: null });
  expect(result.body.request.replacementSlot).toBeUndefined();
  expect((await Draft.findById(f.draft._id)).courses[0].assignedSlots.map(String)).toEqual([body.currentSlotId]);
});
test('41 and 42 show own status/response and allow pending-only withdrawal', async () => {
  const row = (await submitSlot()).body.request;
  expect((await api('get', 'schedules/slot-change-requests', f.student)).body.requests[0].status).toBe('Pending');
  expect((await api('patch', `schedules/slot-change-requests/${row._id}/withdraw`, f.student)).status).toBe(200);
  expect((await api('patch', `schedules/slot-change-requests/${row._id}/withdraw`, f.student)).status).toBe(409);
});
test('43–46 scope, search, combined filters and open request details', async () => {
  const row = (await submitSlot()).body.request;
  expect((await api('get', 'schedules/slot-change-requests', f.other)).body.requests).toHaveLength(0);
  expect((await api('get', `schedules/slot-change-requests/${row._id}`, f.other)).status).toBe(404);
  const today = new Date().toISOString().slice(0, 10);
  const list = await api('get', `schedules/slot-change-requests?search=Dina&status=Pending&course=CSEN%20301&advisor=${f.advisor._id}&from=${today}&to=${today}`, f.coordinator);
  expect(list.body.requests).toHaveLength(1); expect((await api('get', `schedules/slot-change-requests/${row._id}`, f.advisor)).status).toBe(200);
  expect((await api('get', 'schedules/slot-change-requests?search=missing', f.coordinator)).body.requests).toHaveLength(0);
});
test('47 shows exact alternatives, remaining seats and clash results', async () => {
  const row = (await submitSlot()).body.request; const r = await api('get', `schedules/slot-change-requests/${row._id}`, f.advisor);
  expect(r.body.alternatives).toHaveLength(2); expect(r.body.alternatives[1]).toMatchObject({ remainingSeats: 1, clashes: [], available: true });
});
test('48 approval changes draft assignment and occupancy atomically, retains review state', async () => {
  const row = (await submitSlot()).body.request;
  const r = await api('patch', `schedules/slot-change-requests/${row._id}/decision`, f.advisor, { decision: 'Approved', replacementSlotId: String(f.offering.slots[2]._id), responseNote: 'Tuesday approved' });
  expect(r.status).toBe(200); const draft = await Draft.findById(f.draft._id); expect(draft.status).toBe('Ready for Student Review');
  expect(draft.courses[0].assignedSlots.map(String)).toEqual([String(f.offering.slots[2]._id)]);
  const slots = (await Offering.findById(f.offering._id)).slots; expect(slots[0].assignedCount).toBe(3); expect(slots[2].assignedCount).toBe(1);
  expect((await api('get', 'schedules/slot-change-requests', f.student)).body.requests[0].responseNote).toBe('Tuesday approved');
  expect((await api('patch', `schedules/slot-change-requests/${row._id}/withdraw`, f.student)).status).toBe(409);
});
test('48 revalidates final seat and rejects without a partial update', async () => {
  const row = (await submitSlot()).body.request; await Offering.updateOne({ _id: f.offering._id }, { 'slots.2.assignedCount': 1 });
  expect((await api('patch', `schedules/slot-change-requests/${row._id}/decision`, f.advisor, { decision: 'Approved', replacementSlotId: String(f.offering.slots[2]._id) })).status).toBe(409);
  expect((await SlotRequest.findById(row._id)).status).toBe('Pending'); expect((await Draft.findById(f.draft._id)).courses[0].assignedSlots.map(String)).toEqual([String(f.offering.slots[0]._id)]);
});
test('48 rejection records response without changing assignments', async () => {
  const row = (await submitSlot()).body.request;
  expect((await api('patch', `schedules/slot-change-requests/${row._id}/decision`, f.coordinator, { decision: 'Rejected', responseNote: 'No suitable slot' })).status).toBe(200);
  expect((await Draft.findById(f.draft._id)).courses[0].assignedSlots.map(String)).toEqual([String(f.offering.slots[0]._id)]);
});
test('40/47/48 a student requests one open session and staff may approve only that session', async () => {
  await Offering.updateOne({ _id: f.offering._id }, { 'slots.2.assignedCount': 1 });
  const [assigned] = (await api('get', 'schedules/slot-change-context', f.student)).body.courses[0].slots;
  expect(assigned).toMatchObject({ groupNumber: 1, pendingRequest: false });
  expect(assigned.options.map((s) => s.groupNumber)).toEqual([2]);
  expect(assigned.options[0]).toMatchObject({ day: 'Monday', remainingSeats: 9 }); expect(assigned.options[0].clashes).toBeUndefined();
  const body = { courseCode: f.course.code, currentSlotId: String(f.offering.slots[0]._id) };
  for (const requestedSlotId of ['not-an-id', String(f.offering.slots[2]._id), String(f.offering.slots[0]._id)]) {
    expect((await api('post', 'schedules/slot-change-requests', f.student, { ...body, requestedSlotId })).status).toBe(400);
  }
  expect(await SlotRequest.countDocuments()).toBe(0);
  const r = await api('post', 'schedules/slot-change-requests', f.student, { ...body, requestedSlotId: String(f.offering.slots[1]._id) });
  expect(r.status).toBe(201);
  expect(r.body.request).toMatchObject({ status: 'Pending', toGroupNumber: null, requestedSlotSnapshot: { groupNumber: 2, day: 'Monday' } });
  expect(r.body.request.replacementSlot).toBeUndefined();
  expect((await api('get', 'schedules/slot-change-context', f.student)).body.courses[0].slots[0].pendingRequest).toBe(true);
  await Offering.updateOne({ _id: f.offering._id }, { 'slots.2.assignedCount': 0 });
  const detail = (await api('get', `schedules/slot-change-requests/${r.body.request._id}`, f.advisor)).body;
  expect(detail.alternatives.map((s) => s.groupNumber)).toEqual([2]);
  const decide = (slot) => api('patch', `schedules/slot-change-requests/${r.body.request._id}/decision`, f.advisor, { decision: 'Approved', replacementSlotId: String(slot._id) });
  expect((await decide(f.offering.slots[2])).status).toBe(400);
  expect((await decide(f.offering.slots[1])).status).toBe(200);
  expect((await Draft.findById(f.draft._id)).courses[0].assignedSlots.map(String)).toEqual([String(f.offering.slots[1]._id)]);
});
test('34/35 offers and accepts only groups whose subjects exactly match', async () => {
  const extra = await Course.create({ code: 'CSEN 999', name: 'Extra', creditHours: 2, type: 'core' });
  const other = await Offering.create({ course: extra._id, term: f.term._id, published: true, slots: [
    { type: 'Lecture', groupNumber: 1, day: 'Wednesday', startTime: '08:15', endTime: '09:45', room: 'X', maxCapacity: 10 }] });
  await Group.updateOne({ _id: f.groups[2]._id }, { $push: { courses: { offering: other._id, slotIds: [other.slots[0]._id] } } });
  const eligible = await api('get', 'schedule-swaps/eligible', f.a);
  expect(eligible.body.groups.map((g) => g.name)).toEqual(['Group 2']);
  expect((await submitSwap()).status).toBe(400);
  expect((await api('post', 'schedule-swaps', f.a, { desiredGroupIds: [String(f.groups[1]._id)] })).status).toBe(201);
});
test('35, 37, 39 keep the workflow status in step with the request', async () => {
  const status = async (u) => (await User.findById(u._id).lean()).workflowStatus;
  const opened = await submitSwap();
  expect(await status(f.a)).toBe('Swap Request Open');
  await api('patch', `schedule-swaps/${opened.body.request._id}/withdraw`, f.a);
  expect(await status(f.a)).toBe('Swap Withdrawn');
  const again = await submitSwap();
  await api('patch', `schedule-swaps/${again.body.request._id}/complete`, f.b);
  expect(await status(f.a)).toBe('Swap Completed');
  expect(await status(f.b)).toBe('Swap Completed');
  expect((await api('post', 'schedule-swaps', f.a, { desiredGroupIds: [String(f.groups[0]._id)] })).status).toBe(201);
  await Term.updateOne({ _id: f.term._id }, { swapDeadline: new Date(Date.now() - 86400000 * 2) });
  await api('get', 'schedule-swaps/history', f.a);
  expect(await status(f.a)).toBe('Swap Expired');
});
test('new routes require authentication and correct roles', async () => {
  expect((await request(app).post('/api/schedule-swaps').send({})).status).toBe(401);
  expect((await api('post', 'schedule-swaps', f.student, {})).status).toBe(403);
  expect((await api('get', 'schedules/slot-change-requests', f.a)).status).toBe(403);
});
test('37 swaps every lecture, tutorial and lab while retaining registration identities', async () => {
  const offering = await Offering.findById(f.offering._id);
  for (const type of ['Tutorial', 'Lab']) for (const groupNumber of [1, 2]) offering.slots.push({ type, groupNumber,
    day: type === 'Tutorial' ? 'Wednesday' : 'Thursday', startTime: groupNumber === 1 ? '08:15' : '10:00',
    endTime: groupNumber === 1 ? '09:45' : '11:30', room: type, maxCapacity: 10, assignedCount: 1 });
  await offering.save();
  for (const [student, group] of [[f.a, 1], [f.b, 2], [f.c, 2]]) await Registration.updateOne({ student: student._id },
    { assignedSlots: offering.slots.filter((s) => s.groupNumber === group).map((s) => s._id) });
  const before = await Registration.find({ student: { $in: [f.a._id, f.b._id] } }).sort({ student: 1 }).lean();
  const row = (await submitSwap()).body.request;
  expect((await api('patch', `schedule-swaps/${row._id}/complete`, f.b)).status).toBe(200);
  const after = await Registration.find({ student: { $in: [f.a._id, f.b._id] } }).sort({ student: 1 }).lean();
  expect(after.map((r) => String(r._id))).toEqual(before.map((r) => String(r._id)));
  expect(after[0].assignedSlots.map(String)).toEqual(before[1].assignedSlots.map(String).sort());
  expect(after[1].assignedSlots.map(String)).toEqual(before[0].assignedSlots.map(String).sort());
});
test('47 detects clashes against another selected course', async () => {
  const course = await Course.create({ code: 'MATH 301', name: 'Math', creditHours: 3, type: 'core' });
  const offering = await Offering.create({ course: course._id, term: f.term._id, published: true,
    slots: [{ type: 'Lecture', groupNumber: 1, day: 'Tuesday', startTime: '09:00', endTime: '10:30', room: 'D', maxCapacity: 10, assignedCount: 1 }] });
  await Draft.updateOne({ _id: f.draft._id }, { $push: { courses: { course: course._id, courseCode: course.code, courseName: course.name,
    category: 'core', creditHours: 3, assignedSlots: [offering.slots[0]._id] } } });
  const row = (await submitSlot()).body.request;
  const result = await api('get', `schedules/slot-change-requests/${row._id}`, f.advisor);
  expect(result.body.alternatives[1].available).toBe(false); expect(result.body.alternatives[1].clashes[0]).toContain('MATH 301');
  expect((await api('patch', `schedules/slot-change-requests/${row._id}/decision`, f.advisor,
    { decision: 'Approved', replacementSlotId: String(f.offering.slots[2]._id) })).status).toBe(409);
});
test('48 two simultaneous approvals cannot allocate the final seat twice', async () => {
  const otherStudent = await user('Eman', 'Advising Student', { advisor: f.advisor._id });
  const source = f.draft.toObject(); delete source._id; delete source.__v;
  await Draft.create({ ...source, student: otherStudent._id });
  const first = (await submitSlot()).body.request;
  const second = (await api('post', 'schedules/slot-change-requests', otherStudent,
    { courseCode: f.course.code, currentSlotId: String(f.offering.slots[0]._id) })).body.request;
  const results = await Promise.all([first, second].map((r) => api('patch', `schedules/slot-change-requests/${r._id}/decision`, f.advisor,
    { decision: 'Approved', replacementSlotId: String(f.offering.slots[2]._id) })));
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect((await Offering.findById(f.offering._id)).slots[2].assignedCount).toBe(1);
});
test('48 processing after request submission blocks approval', async () => {
  const row = (await submitSlot()).body.request;
  await Draft.updateOne({ _id: f.draft._id }, { status: 'Processed', processedAt: new Date() });
  expect((await api('patch', `schedules/slot-change-requests/${row._id}/decision`, f.advisor,
    { decision: 'Approved', replacementSlotId: String(f.offering.slots[2]._id) })).status).toBe(409);
});

