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
const app = require('../src/app');
const User = require('../src/models/User');
const Course = require('../src/models/Course');
const Draft = require('../src/models/AdvisingScheduleDraft');
const validateAdvisingDraft = require('../src/utils/validateAdvisingDraft');

// Req 60 - add the bachelor project to any eligible student's schedule.
let mongo, advisor, student;
const add = (semester = 'Spring') => request(app).post(`/api/students/${student._id}/bachelor-project`)
  .set('Authorization', `Bearer ${jwt.sign({ id: String(advisor._id), tokenVersion: 0 }, process.env.JWT_SECRET)}`).send({ semester });
const entry = (code, category) => ({ course: new mongoose.Types.ObjectId(), courseCode: code, courseName: code, category, creditHours: 4 });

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
