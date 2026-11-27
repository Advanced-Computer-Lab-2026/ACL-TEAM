const mongoose = require('mongoose');
const createDatabase = require('./helpers/reminderDatabase');
const request = require('supertest');
const jwt = require('jsonwebtoken');
process.env.JWT_SECRET = 'bachelor-project-tests';
jest.mock('../src/services/notificationService', () => new Proxy({}, { get: () => jest.fn().mockResolvedValue([]) }));
// Eligibility has its own tests; here every student is treated as eligible.
jest.mock('../src/utils/advisingStudentSummary', () => ({
  ...jest.requireActual('../src/utils/advisingStudentSummary'),
  isBachelorProjectEligible: () => true,
}));
// Stripe is never called in tests: checkouts get a fake session, and each test says how Stripe reports it.
const mockStripeOutcome = { value: 'success' };
jest.mock('../src/services/stripeCheckout', () => ({
  ...jest.requireActual('../src/services/stripeCheckout'),
  isConfigured: () => true,
  createCheckout: jest.fn(async ({ reference }) => ({ id: `cs_test_${reference}`, url: `https://checkout.stripe.com/c/pay/cs_test_${reference}` })),
  resolveCheckout: jest.fn(async () => mockStripeOutcome.value),
}));

const app = require('../src/app');
const User = require('../src/models/User');
const Course = require('../src/models/Course');
const Draft = require('../src/models/AdvisingScheduleDraft');
const validateAdvisingDraft = require('../src/utils/validateAdvisingDraft');
const Term = require('../src/models/Term');
const Offering = require('../src/models/CourseOffering');
const ExtraHoursRequest = require('../src/models/ExtraHoursRequest');
const { bachelorCourseCounts } = require('../src/utils/validateAdvisingDraft');

// Req 60 - add the bachelor project to any eligible student's schedule.
let mongo, advisor, student;
const add = (semester = 'Spring') => request(app).post(`/api/students/${student._id}/bachelor-project`)
  .set('Authorization', `Bearer ${jwt.sign({ id: String(advisor._id), tokenVersion: 0 }, process.env.JWT_SECRET)}`).send({ semester });
const entry = (code, category) => ({ course: new mongoose.Types.ObjectId(), courseCode: code, courseName: code, category, creditHours: 4 });
const api = (method, path, actor, body) => request(app)[method](`/api/${path}`)
  .set('Authorization', `Bearer ${jwt.sign({ id: String(actor._id), tokenVersion: 0 }, process.env.JWT_SECRET)}`).send(body);

async function companionFixture() {
  await User.updateOne({ _id: student._id }, { gpa: 2, advisingReason: 'Transfer from another major/university' });
  const now = Date.now();
  const term = await Term.create({ name: 'Winter', academicYear: '2026/2027',
    termStart: new Date(now + 86400000), termEnd: new Date(now + 90 * 86400000),
    teachingStart: new Date(now + 86400000), teachingEnd: new Date(now + 80 * 86400000),
    advisingDeadline: new Date(now + 86400000), swapDeadline: new Date(now + 86400000) });
  const course = await Course.create({ code: 'CSEN 901', name: 'Artificial Intelligence', creditHours: 4,
    type: 'core', faculty: 'MET', majors: ['CS'], recommendedSemester: 9, offeringSeason: ['Winter'], lectureHours: 2 });
  const offering = await Offering.create({ term: term._id, course: course._id, published: true,
    slots: [{ type: 'Lecture', day: 'Sunday', groupNumber: 1, startTime: '08:15', endTime: '09:45',
      room: 'A', maxCapacity: 20, assignedCount: 1 }] });
  await Draft.create({ student: student._id, advisor: advisor._id, term: term._id, mandatorySelectedAt: new Date(),
    courses: [{ course: course._id, courseCode: course.code, courseName: course.name, category: 'core',
      creditHours: course.creditHours, assignedSlots: offering.slots.map((slot) => slot._id) }] });
  expect((await add('Winter')).status).toBe(200);
  const coordinator = await User.create({ role: 'Coordinator', fullName: 'Coordinator', email: 'coord@fixture.invalid', password: 'fixture-hash' });
  return { term, course, coordinator };
}

beforeAll(async () => {
  mongo = await createDatabase({ replicaSet: true });
  await mongoose.connect(mongo.getUri());
}, 180000);
beforeEach(async () => {
  await Promise.all(Object.values(mongoose.connection.collections).map((c) => c.deleteMany({})));
  advisor = await User.create({ role: 'Advisor', fullName: 'Advisor', email: 'advisor@fixture.invalid', password: 'fixture-hash' });
  student = await User.create({ role: 'Advising Student', fullName: 'Student', email: 'student@fixture.invalid', password: 'fixture-hash', advisor: advisor._id, faculty: 'MET', major: 'CS', currentSemester: 9, gpa: 4 });
  await Course.create({ code: 'BACH 800', name: 'Bachelor Project', creditHours: 15, type: 'core', faculty: 'MET', majors: ['CS'] });
});
afterAll(async () => { await mongoose.disconnect(); if (mongo) await mongo.stop(); });
jest.setTimeout(180000);

test('60 adds the project to a draft that already has more than two core courses and reports the excess', async () => {
  await Draft.create({ student: student._id, advisor: advisor._id, status: 'Draft', courses: ['A 1', 'A 2', 'A 3'].map((code) => entry(code, 'core')) });
  const res = await add('Winter');
  expect(res.status).toBe(200);
  expect(res.body.message).toMatch(/3 core and 0 humanities/);
  const draft = await Draft.findOne({ student: student._id }).lean();
  expect(draft.bachelorProject).toEqual(expect.objectContaining({ courseCode: 'BACH 800', semester: 'Winter', approvalStatus: 'Pending' }));
  const issues = validateAdvisingDraft(draft, { mandatory: [], courseByCode: new Map(), offeringByCourse: new Map(), registrations: [], allowance: 30 }).issues;
  expect(issues.filter((issue) => issue.code === 'BACHELOR_COURSE_LIMIT')).toHaveLength(1);
});

test('60 creates the draft when the student has none', async () => {
  const res = await add();
  expect(res.status).toBe(200);
  expect((await Draft.findOne({ student: student._id }).lean()).bachelorProject.semester).toBe('Spring');
});

test('60 does not silently reopen a processed schedule', async () => {
  await Draft.create({ student: student._id, advisor: advisor._id, status: 'Processed', processedAt: new Date(), courses: [] });
  const res = await add();
  expect(res.status).toBe(409);
  const draft = await Draft.findOne({ student: student._id }).lean();
  expect(draft.status).toBe('Processed');
  expect(draft.bachelorProject?.courseCode).toBeUndefined();
});

test('60 within the limits there is no course-limit issue', () => {
  const draft = { bachelorProject: { approvalStatus: 'Approved' }, courses: [entry('A', 'core'), entry('B', 'core'), entry('H', 'huma'), entry('I', 'huma')] };
  const { issues } = validateAdvisingDraft(draft, { mandatory: [], courseByCode: new Map(), offeringByCourse: new Map(), registrations: [], allowance: 30 });
  expect(issues.map((issue) => issue.code)).not.toContain('BACHELOR_COURSE_LIMIT');
});

test('60 approving extra hours also approves the pending bachelor project', async () => {
  await Draft.create({ student: student._id, advisor: advisor._id, status: 'Draft', courses: [] });
  expect((await add()).status).toBe(200);
  const res = await request(app).post(`/api/students/${student._id}/extra-hours-decision`)
    .set('Authorization', `Bearer ${jwt.sign({ id: String(advisor._id), tokenVersion: 0 }, process.env.JWT_SECRET)}`)
    .send({ decision: 'Approved', requestedHours: 2 });
  expect(res.status).toBe(200);
  expect(res.body.message).toMatch(/bachelor project on the draft is approved too/);
  const draft = await Draft.findOne({ student: student._id }).lean();
  expect(draft.bachelorProject.approvalStatus).toBe('Approved');
  expect(draft.approvedExtraHours).toBe(2);
  const { issues } = validateAdvisingDraft(draft, { mandatory: [], courseByCode: new Map(), offeringByCourse: new Map(), registrations: [], allowance: 30 });
  expect(issues.map((issue) => issue.code)).not.toContain('PROJECT_APPROVAL_REQUIRED');
});

test('60 counts Seminar and Introduction to Management as humanities in legacy drafts', () => {
  expect(bachelorCourseCounts([entry('A', 'core'), entry('B', 'core'), entry('SEMN 1001', 'core'), entry('MNGT 601', 'core')]))
    .toEqual({ core: 2, huma: 2 });
  expect(bachelorCourseCounts([entry('DE 101', 'core'), entry('HUMA 1001', 'core')])).toEqual({ core: 0, huma: 2 });
});

test.each(['wallet', 'installment', 'gateway'])('60 companion course is charged in full and processing unlocks after %s settlement', async (method) => {
  const { course, coordinator } = await companionFixture();
  const draftPath = `students/${student._id}/draft-schedule`;
  const options = await api('get', `extra-hours-requests/options/${student._id}`, advisor);
  expect(options.status).toBe(200);
  expect(options.body.courses).toEqual(expect.arrayContaining([expect.objectContaining({ code: course.code })]));
  const partial = await api('post', 'extra-hours-requests', advisor, { studentId: String(student._id), items: [{ courseCode: course.code, hours: 1 }] });
  expect(partial.status).toBe(400);
  const created = await api('post', 'extra-hours-requests', advisor, { studentId: String(student._id), items: [{ courseCode: course.code, hours: 4 }] });
  expect(created.status).toBe(201);
  expect(created.body.request.totalCost).toBe(3200);
  const requestId = created.body.request._id;
  const approved = await api('post', `extra-hours-requests/${requestId}/decision`, coordinator, { decision: 'Approved', note: 'Approved companion course' });
  expect(approved.status).toBe(200);
  let schedule = await api('get', draftPath, advisor);
  expect(schedule.body.validation.valid).toBe(true);
  expect(schedule.body.processing.canProcess).toBe(false);
  await User.updateOne({ _id: student._id }, { walletBalance: 10000 });
  const settled = await api('post', `extra-hours-requests/${requestId}/settle/${method}`, student, { confirm: true });
  expect(settled.status).toBe(201);
  if (method === 'gateway') {
    mockStripeOutcome.value = 'success';
    expect((await api('post', `extra-hours-requests/${requestId}/settle/gateway/complete`, student,
      { recordId: settled.body.record._id })).status).toBe(200);
  }
  schedule = await api('get', draftPath, advisor);
  expect(schedule.body.processing.canProcess).toBe(true);
  expect(schedule.body.draft.bachelorProject.paymentStatus).toBe(method === 'installment' ? 'Deferred to Next Installment' : 'Paid');
  expect(schedule.body.draft.courses).toHaveLength(1);
  expect((await api('post', `${draftPath}/ready`, advisor)).status).toBe(200);
  const processed = await api('post', `students/${student._id}/schedule-lifecycle`, advisor, { action: 'processed' });
  expect(processed.status).toBe(200);
  const studentSchedule = await api('get', 'schedules/me', student);
  expect(studentSchedule.status).toBe(200);
  expect(studentSchedule.body.bachelorProject.paymentStatus).toBe(method === 'installment' ? 'Deferred to Next Installment' : 'Paid');
  expect((await User.findById(student._id)).walletBalance).toBe(method === 'wallet' ? 6800 : 10000);
});

test('60 rejects a mismatched season and ignores legacy payment flags without a paid request', async () => {
  await companionFixture();
  expect((await add('Spring')).status).toBe(409);
  const path = `students/${student._id}/draft-schedule`;
  await Draft.updateOne({ student: student._id }, { paymentChoice: 'Wallet', settlementDecision: 'Approved',
    'bachelorProject.approvalStatus': 'Approved', 'bachelorProject.paymentStatus': 'Paid' });
  let schedule = await api('get', path, advisor);
  expect(schedule.body.validation.issues).toContainEqual(expect.objectContaining({ code: 'PROJECT_APPROVAL_REQUIRED' }));
  expect(schedule.body.processing.canProcess).toBe(false);
  await Draft.updateOne({ student: student._id }, { 'bachelorProject.semester': 'Spring' });
  schedule = await api('get', path, advisor);
  expect(schedule.body.validation.issues).toContainEqual(expect.objectContaining({ code: 'PROJECT_TERM_MISMATCH' }));
});

test('60 gateway failure and reversed charges do not settle companion courses', async () => {
  const { course, coordinator } = await companionFixture();
  const created = await api('post', 'extra-hours-requests', advisor, { studentId: String(student._id), items: [{ courseCode: course.code, hours: 4 }] });
  expect(created.status).toBe(201);
  const id = created.body.request._id;
  expect((await api('post', `extra-hours-requests/${id}/decision`, coordinator, { decision: 'Approved', note: 'Approved companion' })).status).toBe(200);
  const checkout = await api('post', `extra-hours-requests/${id}/settle/gateway`, student, {});
  expect(checkout.status).toBe(201);
  mockStripeOutcome.value = 'failure';
  expect((await api('post', `extra-hours-requests/${id}/settle/gateway/complete`, student,
    { recordId: checkout.body.record._id })).status).toBe(200);
  let schedule = await api('get', `students/${student._id}/draft-schedule`, advisor);
  expect(schedule.body.processing.canProcess).toBe(false);
  expect((await Draft.findOne({ student: student._id })).approvedExtraHours).toBe(0);
  await ExtraHoursRequest.updateOne({ _id: id }, { 'settlement.status': 'Refunded' });
  schedule = await api('get', `students/${student._id}/draft-schedule`, advisor);
  expect(schedule.body.validation.issues).toContainEqual(expect.objectContaining({ code: 'PROJECT_APPROVAL_REQUIRED' }));
  await ExtraHoursRequest.updateOne({ _id: id }, { term: new mongoose.Types.ObjectId(), 'settlement.status': 'Paid' });
  schedule = await api('get', `students/${student._id}/draft-schedule`, advisor);
  expect(schedule.body.processing.canProcess).toBe(false);
});

test('60 both staff roles can add the project and other advisors cannot', async () => {
  const { coordinator } = await companionFixture();
  await Draft.updateOne({ student: student._id }, { bachelorProject: null });
  expect((await api('post', `students/${student._id}/bachelor-project`, coordinator, { semester: 'Winter' })).status).toBe(200);
  expect((await api('post', `students/${student._id}/bachelor-project`, coordinator, { semester: 'Summer' })).status).toBe(400);
  const other = await User.create({ role: 'Advisor', fullName: 'Other', email: 'other@fixture.invalid', password: 'fixture-hash' });
  expect((await api('post', `students/${student._id}/bachelor-project`, other, { semester: 'Winter' })).status).toBe(404);
});

test('60 repeated add preserves the review status, project approval and payment', async () => {
  await companionFixture();
  await Draft.updateOne({ student: student._id }, { status: 'Ready for Student Review',
    'bachelorProject.approvalStatus': 'Approved', 'bachelorProject.paymentStatus': 'Paid' });
  const before = await Draft.findOne({ student: student._id }).lean();
  const result = await add('Winter');
  expect(result.status).toBe(409);
  expect(result.body.message).toMatch(/already added/);
  expect(await Draft.findOne({ student: student._id }).lean()).toEqual(before);
});

test.each([true, false])('60 concurrent additions do not reset the winning project (existing draft %s)', async (existing) => {
  if (existing) await Draft.create({ student: student._id, advisor: advisor._id, courses: [] });
  await Draft.init();
  const results = await Promise.all([add('Winter'), add('Winter')]);
  expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
  expect(await Draft.countDocuments({ student: student._id })).toBe(1);
});

test('60 rejects requests for a third core course before any charge is created', async () => {
  const { course } = await companionFixture();
  const term = await Term.findOne({ name: 'Winter' });
  const second = await Course.create({ code: 'CSEN 902', name: 'Second', creditHours: 4,
    type: 'core', faculty: 'MET', majors: ['CS'], recommendedSemester: 9 });
  const third = await Course.create({ code: 'CSEN 903', name: 'Third', creditHours: 4,
    type: 'core', faculty: 'MET', majors: ['CS'], recommendedSemester: 9 });
  await Offering.insertMany([second, third].map((course) => ({ course: course._id, term: term._id, published: true })));
  const result = await api('post', 'extra-hours-requests', advisor, { studentId: String(student._id),
    items: [course, second, third].map((course) => ({ courseCode: course.code, hours: 4 })) });
  expect(result.status).toBe(400);
  expect(result.body.message).toMatch(/two core and two humanities/);
  expect(await ExtraHoursRequest.countDocuments()).toBe(0);
});
