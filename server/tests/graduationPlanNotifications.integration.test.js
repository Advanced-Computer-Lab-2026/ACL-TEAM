const mongoose = require('mongoose');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const createDatabase = require('./helpers/reminderDatabase');
const app = require('../src/app');
const User = require('../src/models/User');
const Plan = require('../src/models/GraduationPlan');
const Notification = require('../src/models/Notification');
const ExitExamRequest = require('../src/models/ExitExamRequest');
const { futureTerms } = require('../src/services/graduationPlanService');

process.env.JWT_SECRET = 'graduation-plan-notification-tests';
let mongo, coordinator, student, unrelated, plan;
const decide = (status) => request(app).patch(`/api/graduation-plans/${student._id}`)
  .set('Authorization', `Bearer ${jwt.sign({ id: String(coordinator._id), tokenVersion: 0 }, process.env.JWT_SECRET)}`)
  .send({ graduationPlanDecision: { status, responseNote: 'Coordinator response for notification test.' } });

beforeAll(async () => {
  mongo = await createDatabase();
  await mongoose.connect(mongo.getUri());
}, 180000);
beforeEach(async () => {
  await Promise.all(Object.values(mongoose.connection.collections).map((collection) => collection.deleteMany({})));
  coordinator = await User.create({ fullName: 'Coordinator', email: 'coordinator@fixture.invalid', role: 'Coordinator', password: 'fixture-password' });
  const advisor = await User.create({ fullName: 'Advisor', email: 'advisor@fixture.invalid', role: 'Advisor', password: 'fixture-password' });
  [student, unrelated] = await User.create(['student', 'unrelated'].map((name) => ({ fullName: name,
    email: `${name}@fixture.invalid`, role: 'Advising Student', gpa: 4, advisor: advisor._id, password: 'fixture-password' })));
  const term = futureTerms([], new Date(), 1)[0];
  plan = await Plan.create({ student: student._id, advisor: advisor._id, status: 'Submitted',
    totalCreditHours: 4, remainingCourseCount: 1, submittedAt: new Date(),
    terms: [{ name: term.name, academicYear: term.academicYear, creditHourLimit: 24, creditHours: 4,
      courses: [{ code: 'CSEN 901', name: 'Artificial Intelligence', creditHours: 4 }] }] });
});
afterAll(async () => { await mongoose.disconnect(); await mongo?.stop(); });
afterEach(() => jest.restoreAllMocks());
jest.setTimeout(180000);

test.each([['Accepted', 'success'], ['Rejected', 'warning']])('117 notifies only the student after a plan is %s', async (decision, type) => {
  expect((await decide(decision)).status).toBe(200);
  const notices = await Notification.find({ user: student._id }).lean();
  expect(notices).toHaveLength(1);
  expect(notices[0]).toMatchObject({ type, category: 'graduation_plan_decision', read: false });
  expect(notices[0].message).toContain(decision);
  expect(notices[0].message).toContain('Coordinator response for notification test.');
  expect(await Notification.countDocuments({ user: unrelated._id })).toBe(0);
  expect((await decide(decision)).status).toBe(409);
  expect(await Notification.countDocuments({ user: student._id })).toBe(1);
});

test('117 concurrent graduation-plan decisions produce one decision notification', async () => {
  const results = await Promise.all([decide('Accepted'), decide('Rejected')]);
  expect(results.map((result) => result.status).sort()).toEqual([200, 409]);
  expect(await Notification.countDocuments({ user: student._id })).toBe(1);
});

test('117 notification storage failure preserves the committed plan decision', async () => {
  jest.spyOn(Notification, 'insertMany').mockRejectedValueOnce(new Error('Notification storage unavailable'));
  jest.spyOn(console, 'error').mockImplementation(() => {});
  expect((await decide('Accepted')).status).toBe(200);
  expect((await Plan.findById(plan._id)).status).toBe('Accepted');
});

test.each([['Approved', 'success'], ['Rejected', 'warning']])('117 notifies the student of an exit-exam request %s decision', async (status, type) => {
  await Plan.updateOne({ _id: plan._id }, { status: 'Draft',
    unassignedCourses: [{ code: 'CSEN 901', name: 'Artificial Intelligence', reason: 'Pending exit-exam request' }] });
  const exam = await ExitExamRequest.create({ student: student._id, advisor: plan.advisor,
    courseCode: 'CSEN 901', reason: 'Cannot repeat the course before graduation.', status: 'Pending' });
  const response = await request(app).patch(`/api/graduation-plans/${student._id}`)
    .set('Authorization', `Bearer ${jwt.sign({ id: String(coordinator._id), tokenVersion: 0 }, process.env.JWT_SECRET)}`)
    .send({ exitExamRequestDecision: { requestId: String(exam._id), status, responseNote: 'Exit-exam decision test.' } });
  expect(response.status).toBe(200);
  const notices = await Notification.find({ user: student._id }).lean();
  expect(notices).toHaveLength(1);
  expect(notices[0]).toMatchObject({ category: 'exit_exam_decision', type, read: false });
  expect(notices[0].message).toContain(status);
  expect(notices[0].message).toContain('Exit-exam decision test.');
  expect(await Notification.countDocuments({ user: unrelated._id })).toBe(0);
});
