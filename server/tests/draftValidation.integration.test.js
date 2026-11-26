const mongoose = require('mongoose');
const createDatabase = require('./helpers/reminderDatabase');
const request = require('supertest');
const jwt = require('jsonwebtoken');
process.env.JWT_SECRET = 'draft-validation-tests';
jest.mock('../src/services/notificationService', () => new Proxy({}, { get: () => jest.fn().mockResolvedValue([]) }));
const app = require('../src/app');
const User = require('../src/models/User');
const Course = require('../src/models/Course');
const Term = require('../src/models/Term');
const Offering = require('../src/models/CourseOffering');
const Registration = require('../src/models/CourseRegistration');
const Draft = require('../src/models/AdvisingScheduleDraft');
const Removal = require('../src/models/MandatoryCourseRemovalRequest');
let mongo, student, advisor, coordinator, other, term, course, offering, draft;
const api = (method, path, actor, body) => request(app)[method](`/api/${path}`)
  .set('Authorization', `Bearer ${jwt.sign({ id: String(actor._id), tokenVersion: 0 }, process.env.JWT_SECRET)}`).send(body);
const url = () => `students/${student._id}/draft-schedule`;
const slot = (type, day, extra = {}) => ({ type, day, groupNumber: 1, startTime: '08:15', endTime: '09:45', room: 'A', maxCapacity: 1, assignedCount: 1, ...extra });
const entry = (c, slots) => ({ course: c._id, courseCode: c.code, courseName: c.name, category: c.type, creditHours: c.creditHours, assignedSlots: slots.map((s) => s._id) });
beforeAll(async () => {
  mongo = await createDatabase({ replicaSet: true });
  await mongoose.connect(mongo.getUri());
}, 180000);
beforeEach(async () => {
  await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
  [advisor, coordinator, other] = await User.insertMany(['Advisor', 'Coordinator', 'Advisor'].map((role, i) => ({ role, fullName: `Staff ${i}`, email: `staff${i}@fixture.invalid`, password: 'fixture-hash' })));
  [student] = await User.insertMany([{ role: 'Advising Student', fullName: 'Student', email: 'student@fixture.invalid', password: 'fixture-hash', advisor: advisor._id, faculty: 'MET', major: 'CS', currentSemester: 5, gpa: 4 }]);
  const now = Date.now();
  term = await Term.create({ name: 'Winter', academicYear: '2026/2027', termStart: new Date(now + 86400000), termEnd: new Date(now + 86400000 * 90), teachingStart: new Date(now + 86400000), teachingEnd: new Date(now + 86400000 * 80), advisingDeadline: new Date(now + 86400000), swapDeadline: new Date(now + 86400000) });
  course = await Course.create({ code: 'CSEN 501', name: 'Software', creditHours: 6, type: 'core', majors: ['CS'], lectureHours: 2, tutorialHours: 2, labHours: 2 });
  offering = await Offering.create({ term: term._id, course: course._id, published: true, slots: [slot('Lecture', 'Sunday'), slot('Tutorial', 'Monday'), slot('Lab', 'Tuesday')] });
  draft = await Draft.create({ student: student._id, advisor: advisor._id, term: term._id, status: 'Draft', courses: [entry(course, offering.slots)] });
});
afterAll(async () => { await mongoose.disconnect(); if (mongo) await mongo.stop(); });
jest.setTimeout(180000);

test('79 returns all issue categories together without changing the draft', async () => {
  const mandatory = await Course.create({ code: 'CSEN 301', name: 'Mandatory', creditHours: 4, type: 'core', majors: ['CS'] });
  const past = await Offering.create({ course: mandatory._id, term: term._id, published: true });
  await Registration.create({ student: student._id, term: term._id, offering: past._id, academicResult: 'failed' });
  await Course.updateOne({ _id: course._id }, { prerequisites: ['CSEN 101'], creditHours: 50 });
  await Offering.updateOne({ _id: offering._id }, { published: false, 'slots.1.day': 'Sunday', 'slots.0.assignedCount': 2 });
  await Draft.updateOne({ _id: draft._id }, { 'courses.0.assignedSlots': offering.slots.slice(0, 2).map((s) => s._id) });
  const result = await api('get', url(), advisor);
  expect(result.status).toBe(200);
  expect(result.body.validation.valid).toBe(false);
  expect(result.body.validation.issues.map((i) => i.code)).toEqual(expect.arrayContaining([
    'MISSING_MANDATORY_COURSE', 'MISSING_REQUIRED_SLOT', 'UNMET_PREREQUISITE', 'UNPUBLISHED_OFFERING', 'TIMETABLE_CLASH', 'CAPACITY_EXCEEDED', 'CREDIT_HOURS_EXCEEDED',
  ]));
  expect((await Draft.findById(draft._id)).status).toBe('Draft');
  const refused = await api('post', `${url()}/ready`, advisor);
  expect(refused.status).toBe(409);
  expect(refused.body.validation.issues).toEqual(result.body.validation.issues);
});

test.each(['advisor', 'coordinator'])('80 %s can publish a valid draft for read-only student review', async (actor) => {
  const before = await api('get', 'schedules/me', student);
  expect(before.body.courses).toEqual([]);
  expect((await api('get', 'schedules/slot-change-context', student)).body.courses).toEqual([]);
  expect((await api('get', url(), advisor)).body.validation.valid).toBe(true); // full but reserved slots are valid
  const result = await api('post', `${url()}/ready`, actor === 'advisor' ? advisor : coordinator);
  expect(result.status).toBe(200);
  expect(result.body.draft).toMatchObject({ status: 'Ready for Student Review', editable: false });
  const view = await api('get', 'schedules/me', student);
  expect(view.status).toBe(200);
  expect(view.body).toMatchObject({ readOnly: true, term: { id: String(term._id) } });
  expect(view.body.courses[0].schedule.lab).toHaveLength(1);
  expect((await api('get', 'schedules/slot-change-context', student)).body.canRequest).toBe(true);
  expect((await api('get', 'schedules/me/pdf', student)).status).toBe(409);
  expect((await api('put', `${url()}/save`, advisor, { note: 'edit' })).status).toBe(409);
  expect((await api('post', `${url()}/ready`, advisor)).status).toBe(409);
});

test('80 revalidates live offerings even after a successful validation read', async () => {
  expect((await api('get', url(), advisor)).body.validation.valid).toBe(true);
  await Offering.updateOne({ _id: offering._id }, { published: false });
  expect((await api('post', `${url()}/ready`, advisor)).status).toBe(409);
  expect((await Draft.findById(draft._id)).status).toBe('Draft');
});

test('79/80 enforce staff role and current advisor ownership', async () => {
  expect((await api('get', url(), other)).status).toBe(404);
  expect((await api('post', `${url()}/ready`, other)).status).toBe(404);
  expect((await api('get', url(), student)).status).toBe(403);
  expect((await api('post', `${url()}/ready`, student)).status).toBe(403);
});

test('80 legacy endpoint cannot bypass validation, including whitespace or decision payloads', async () => {
  await Draft.updateOne({ _id: draft._id }, { courses: [] });
  for (const body of [{}, { status: ' Ready for Student Review ' }, { decision: 'Ready for Student Review' }]) {
    expect((await api('post', `students/${student._id}/schedule-review`, advisor, body)).status).toBe(409);
  }
  await Draft.deleteMany({});
  expect((await api('post', `students/${student._id}/schedule-review`, advisor)).status).toBe(409);
  expect(await Draft.countDocuments()).toBe(0);
});

test('79 detects a required component even if the offering omitted every slot of that type', async () => {
  await Offering.updateOne({ _id: offering._id }, { slots: offering.slots.slice(0, 2) });
  await Draft.updateOne({ _id: draft._id }, { 'courses.0.assignedSlots': offering.slots.slice(0, 2).map((s) => s._id) });
  const result = await api('get', url(), advisor);
  expect(result.body.validation.issues).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'MISSING_REQUIRED_SLOT', message: 'Assign a lab slot for CSEN 501.' })]));
});

test('79 honors an approved mandatory removal and applicable extra hours', async () => {
  await Registration.create({ student: student._id, term: term._id, offering: offering._id, academicResult: 'failed' });
  await Draft.updateOne({ _id: draft._id }, { courses: [] });
  expect((await api('get', url(), advisor)).body.validation.issues.some((i) => i.code === 'MISSING_MANDATORY_COURSE')).toBe(true);
  await Removal.create({ student: student._id, advisor: advisor._id, course: course._id, courseCode: course.code, reasonType: 'First makeup eligibility', reason: 'Approved exception', status: 'Approved' });
  expect((await api('get', url(), advisor)).body.validation.issues.some((i) => i.code === 'MISSING_MANDATORY_COURSE')).toBe(false);
  await Draft.updateOne({ _id: draft._id }, { courses: [entry(course, offering.slots)], approvedExtraHours: 5 });
  await Course.updateOne({ _id: course._id }, { creditHours: 32 });
  expect((await api('get', url(), advisor)).body.validation.issues.some((i) => i.code === 'CREDIT_HOURS_EXCEEDED')).toBe(true); // probation cannot increase allowance
  await User.collection.updateOne({ _id: student._id }, { $set: { gpa: 3 } });
  expect((await api('get', url(), advisor)).body.validation.valid).toBe(true);
});

test('80 refuses processed schedules even if their status is stale', async () => {
  await Draft.updateOne({ _id: draft._id }, { processedAt: new Date() });
  expect((await api('post', `${url()}/ready`, coordinator)).status).toBe(409);
});

test('79 requires every catalogue session, not just one session of each type', async () => {
  await Course.updateOne({ _id: course._id }, { lectureHours: 4 });
  const result = await api('get', url(), coordinator);
  expect(result.body.validation.issues).toContainEqual(expect.objectContaining({ code: 'MISSING_REQUIRED_SLOT', message: 'Assign all 2 required lecture sessions for CSEN 501 (1 assigned).' }));
});

test('80 concurrent ready actions record only one transition', async () => {
  const results = await Promise.all([advisor, coordinator].map((actor) => api('post', `${url()}/ready`, actor)));
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await require('../src/models/WorkflowAction').countDocuments({ student: student._id, kind: 'review' })).toBe(1);
});

const processDraft = (actor = advisor) => api('post', `students/${student._id}/schedule-lifecycle`, actor, { action: 'processed' });

test.each(['Advisor', 'Coordinator'])('81 %s finalizes registrations, history and downloadable immutable timetable', async (role) => {
  await api('post', `${url()}/ready`, advisor);
  const result = await processDraft(role === 'Advisor' ? advisor : coordinator);
  expect(result.status).toBe(200);
  const saved = await Draft.findById(draft._id).select('+lifecycleHistory');
  expect(saved.status).toBe('Processed');
  expect(saved.processedAt).toBeTruthy();
  expect(saved.lifecycleHistory).toHaveLength(1);
  expect((await Registration.findOne({ student: student._id, offering: offering._id })).assignedSlots.map(String)).toEqual(offering.slots.map((s) => String(s._id)));
  expect((await Offering.findById(offering._id)).slots.map((s) => s.assignedCount)).toEqual([1, 1, 1]);
  const view = await api('get', 'schedules/me', student);
  expect(view.body.term.id).toBe(String(term._id)); // final future-term schedule, not an unrelated current term
  expect(view.body.student.scheduleStatus).toBe('Processed');
  expect((await api('get', 'schedules/me/pdf', student)).headers['content-type']).toContain('application/pdf');
  await Offering.updateOne({ _id: offering._id }, { 'slots.0.room': 'Changed after processing' });
  expect((await api('get', 'schedules/me', student)).body.courses[0].schedule.lecture[0].room).toBe('A');
  expect((await api('post', 'schedules/slot-change-requests', student, { courseCode: course.code, currentSlotId: String(offering.slots[0]._id) })).status).toBe(409);
  expect((await processDraft()).status).toBe(409);
});

test('81 blocks every pending slot request, then allows processing after withdrawal', async () => {
  await api('post', `${url()}/ready`, advisor);
  const submitted = await api('post', 'schedules/slot-change-requests', student, { courseCode: course.code, currentSlotId: String(offering.slots[0]._id) });
  expect(submitted.status).toBe(201);
  const refused = await processDraft();
  expect(refused.status).toBe(409);
  expect(refused.body.processing.issues).toContainEqual(expect.objectContaining({ code: 'PENDING_SLOT_CHANGES' }));
  expect(await Registration.countDocuments({ student: student._id })).toBe(0);
  await api('patch', `schedules/slot-change-requests/${submitted.body.request._id}/withdraw`, student);
  expect((await processDraft()).status).toBe(200);
});

test('81 blocks invalid drafts and unresolved project approval or payment choice', async () => {
  await Draft.updateOne({ _id: draft._id }, { bachelorProject: { course: course._id, semester: 'Winter', approvalStatus: 'Pending', paymentStatus: 'Awaiting Payment Choice' } });
  let result = await processDraft();
  expect(result.status).toBe(409);
  expect(result.body.processing.issues.map((i) => i.code)).toEqual(expect.arrayContaining(['PROJECT_APPROVAL_REQUIRED', 'PAYMENT_CHOICE_REQUIRED']));
  await Draft.updateOne({ _id: draft._id }, { 'bachelorProject.approvalStatus': 'Approved' });
  expect((await processDraft()).status).toBe(409);
  await Draft.updateOne({ _id: draft._id }, { paymentChoice: 'Cash' });
  expect((await processDraft()).status).toBe(409);
  await require('../src/models/ExtraHoursRequest').create({ student: student._id, advisor: advisor._id, term: term._id,
    items: [{ course: course._id, code: course.code, name: course.name, creditHours: course.creditHours }],
    decision: { status: 'Approved' }, settlement: { status: 'Paid' } });
  expect((await processDraft()).status).toBe(200);
});

test.each([
  ['Pending', null, 409], ['Rejected', null, 409], ['Approved', 'Awaiting Payment Choice', 409],
  ['Approved', 'Failed', 409], ['Approved', 'Paid', 200], ['Approved', 'Deferred to Next Installment', 200],
])('81 extra-hours decision %s / settlement %s returns %s', async (decision, settlement, status) => {
  await require('../src/models/ExtraHoursRequest').create({ student: student._id, advisor: advisor._id, term: term._id,
    items: [{ course: course._id, code: course.code, name: course.name, creditHours: 1 }],
    decision: { status: decision }, settlement: { status: settlement } });
  expect((await processDraft()).status).toBe(status);
});

test('81 rejects unauthorized staff/students, missing drafts and live validation failures', async () => {
  expect((await processDraft(other)).status).toBe(404);
  expect((await processDraft(student)).status).toBe(403);
  await Offering.updateOne({ _id: offering._id }, { published: false });
  expect((await processDraft()).status).toBe(409);
  await Draft.deleteMany({});
  expect((await processDraft()).status).toBe(409);
  expect(await Draft.countDocuments()).toBe(0);
});

test('81 concurrent processing records just one version', async () => {
  const results = await Promise.all([processDraft(advisor), processDraft(coordinator)]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  const saved = await Draft.findById(draft._id).select('+lifecycleHistory');
  expect(saved.lifecycleHistory).toHaveLength(1);
  expect(saved.scheduleVersion).toBe(1);
});

test('81 processing and a new slot request cannot both succeed', async () => {
  await api('post', `${url()}/ready`, advisor);
  const [processed, submitted] = await Promise.all([processDraft(), api('post', 'schedules/slot-change-requests', student,
    { courseCode: course.code, currentSlotId: String(offering.slots[0]._id) })]);
  expect([processed.status, submitted.status].filter((status) => status === 409)).toHaveLength(1);
  const saved = await Draft.findById(draft._id);
  if (saved.status === 'Processed') expect(await require('../src/models/SlotChangeRequest').countDocuments({ student: student._id, status: 'Pending' })).toBe(0);
});

test('81 a registration conflict rolls back status, history and all registration writes', async () => {
  await Registration.create({ student: student._id, offering: offering._id, term: term._id, academicResult: 'passed' });
  expect((await processDraft()).status).toBe(409);
  const saved = await Draft.findById(draft._id).select('+lifecycleHistory');
  expect(saved.status).toBe('Draft');
  expect(saved.lifecycleHistory).toHaveLength(0);
  expect(saved.processedSchedule).toBeNull();
});

test('81 approved extra hours still require a payment choice when using the draft settlement flow', async () => {
  await User.collection.updateOne({ _id: student._id }, { $set: { gpa: 3 } });
  await Course.updateOne({ _id: course._id }, { creditHours: 32 });
  await Draft.updateOne({ _id: draft._id }, { approvedExtraHours: 2 });
  const result = await processDraft();
  expect(result.status).toBe(409);
  expect(result.body.processing.issues).toContainEqual(expect.objectContaining({ code: 'PAYMENT_CHOICE_REQUIRED' }));
  await Draft.updateOne({ _id: draft._id }, { settlementDecision: 'Deferred' });
  expect((await processDraft()).status).toBe(200);
});

const reopenDraft = (reason, actor = advisor) => api('post', `students/${student._id}/schedule-lifecycle`, actor, { action: 'reopened', reason });

test.each(['Advisor', 'Coordinator'])('82 %s reopens to Draft with a reason and hides sessions until validated review', async (role) => {
  await Term.updateOne({ _id: term._id }, { termStart: new Date(Date.now() - 86400000) });
  expect((await processDraft()).status).toBe(200);
  expect((await api('get', 'students/me/registered-courses', student)).body.courses[0].schedule.lecture).toHaveLength(1);
  const reason = 'Correct the assigned lab group';
  const result = await reopenDraft(`  ${reason}  `, role === 'Advisor' ? advisor : coordinator);
  expect(result.status).toBe(200);
  expect(result.body).toMatchObject({ scheduleStatus: 'Draft', reopeningReason: reason });
  let saved = await Draft.findById(draft._id).select('+lifecycleHistory');
  expect(saved).toMatchObject({ status: 'Draft', processedAt: null, reviewRequiredAfterReopen: true, reopeningReason: reason, scheduleVersion: 1 });
  expect(saved.lifecycleHistory.map((e) => e.action)).toEqual(['processed', 'reopened']);
  expect(saved.lifecycleHistory[1].reason).toBe(reason);
  expect(saved.courses[0].assignedSlots.map(String)).toEqual(offering.slots.map((s) => String(s._id)));
  expect((await User.findById(student._id)).scheduleStatus).toBe('Draft');
  expect((await api('get', 'schedules/me', student)).body.courses).toEqual([]);
  expect((await api('get', 'schedules/me/pdf', student)).status).toBe(409);
  expect((await api('get', 'schedules/slot-change-context', student)).body.courses).toEqual([]);
  expect((await api('get', 'students/me/registered-courses', student)).body.courses[0].schedule).toEqual({ lecture: [], tutorial: [], lab: [] });
  expect((await api('get', url(), advisor)).body.draft).toMatchObject({ editable: true, reopeningReason: reason });
  expect((await processDraft()).body.processing.issues).toContainEqual(expect.objectContaining({ code: 'REVIEW_REQUIRED_AFTER_REOPEN' }));
  expect((await api('put', `${url()}/save`, advisor, { note: 'Revised' })).status).toBe(200);
  expect((await processDraft()).status).toBe(409);
  await Offering.updateOne({ _id: offering._id }, { published: false });
  expect((await api('post', `${url()}/ready`, advisor)).status).toBe(409);
  await Offering.updateOne({ _id: offering._id }, { published: true });
  expect((await api('post', `${url()}/ready`, advisor)).status).toBe(200);
  expect((await api('get', 'schedules/me', student)).body.courses).toHaveLength(1);
  expect((await api('get', 'schedules/slot-change-context', student)).body.canRequest).toBe(true);
  expect((await processDraft()).status).toBe(200);
  saved = await Draft.findById(draft._id).select('+lifecycleHistory');
  expect(saved.scheduleVersion).toBe(2);
  expect(saved.lifecycleHistory.map((e) => e.action)).toEqual(['processed', 'reopened', 'processed']);
});

test('82 requires a nonblank text reason and an existing processed schedule', async () => {
  for (const reason of [undefined, null, 42, {}, [], '', '   ', 'x'.repeat(2001)]) {
    expect((await reopenDraft(reason)).status).toBe(400);
  }
  expect((await reopenDraft('Not processed yet')).status).toBe(409);
  await api('post', `${url()}/ready`, advisor);
  expect((await reopenDraft('Still under review')).status).toBe(409);
  await Draft.deleteMany({});
  expect((await reopenDraft('Missing draft')).status).toBe(409);
  expect(await Draft.countDocuments()).toBe(0);
});

test('82 rejects other advisors, student callers and duplicate concurrent reopenings', async () => {
  await processDraft();
  expect((await reopenDraft('Not mine', other)).status).toBe(404);
  expect((await reopenDraft('Student edit', student)).status).toBe(403);
  const results = await Promise.all([reopenDraft('Correct lab', advisor), reopenDraft('Correct tutorial', coordinator)]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  const saved = await Draft.findById(draft._id).select('+lifecycleHistory');
  expect(saved.lifecycleHistory).toHaveLength(2);
  expect(await require('../src/models/WorkflowAction').countDocuments({ student: student._id, state: 'reopened' })).toBe(1);
});

test('82 revalidation still requires mandatory courses after registrations were finalized', async () => {
  const pastTerm = await Term.create({ name: 'Spring', academicYear: '2025/2026', termStart: new Date('2025-02-01'), termEnd: new Date('2025-06-01'),
    teachingStart: new Date('2025-02-01'), teachingEnd: new Date('2025-05-01'), advisingDeadline: new Date('2025-01-01'), swapDeadline: new Date('2025-01-01') });
  const pastOffering = await Offering.create({ term: pastTerm._id, course: course._id, published: true });
  await Registration.create({ student: student._id, term: pastTerm._id, offering: pastOffering._id, academicResult: 'failed' });
  expect((await processDraft()).status).toBe(200);
  expect((await reopenDraft('Recheck mandatory courses')).status).toBe(200);
  await Draft.updateOne({ _id: draft._id }, { courses: [] });
  const result = await api('post', `${url()}/ready`, advisor);
  expect(result.status).toBe(409);
  expect(result.body.validation.issues).toContainEqual(expect.objectContaining({ code: 'MISSING_MANDATORY_COURSE', courseCode: course.code }));
});
