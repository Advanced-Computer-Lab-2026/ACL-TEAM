const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../src/app');
const createDatabase = require('./helpers/reminderDatabase');
const seed = require('./helpers/pendingWorkFixture');
const { getPendingWork, deriveStudentWork } = require('../src/services/pendingWorkService');
const Action = require('../src/models/WorkflowAction');
const User = require('../src/models/User');
const Draft = require('../src/models/AdvisingScheduleDraft');
const Slot = require('../src/models/SlotChangeRequest');
let database; let fixture;
jest.setTimeout(120000);
const auth = (user) => `Bearer ${jwt.sign({ id: user._id, tokenVersion: 0 }, process.env.JWT_SECRET)}`;
const row = (data, key) => data.students.find((student) => String(student._id) === String(fixture[key]._id));
beforeAll(async () => { process.env.JWT_SECRET = 'pending-work-tests'; database = await createDatabase({ replicaSet: true }); await mongoose.connect(database.getUri()); });
beforeEach(async () => { fixture = await seed(); });
afterAll(async () => { await mongoose.disconnect(); if (database) await database.stop(); });

test('includes every student and derives all required workflow stages without stored free-text statuses', async () => {
  const data = await getPendingWork();
  expect(data.students).toHaveLength(14);
  const expected = { openSwap: 'Swap Request Open', completedSwap: 'Swap Completed', assigned: 'Schedule Assigned',
    noSchedule: 'Awaiting Schedule Assignment', draft: 'Draft', review: 'Ready for Student Review',
    changes: 'Change Request Pending', approval: 'Pending Approval', settlement: 'Awaiting Payment Choice', ready: 'Ready to Process',
    processed: 'Processed', unassigned: 'Awaiting Advisor Assignment', reopened: 'Reopened', deferred: 'Deferred to Next Installment' };
  for (const [key, status] of Object.entries(expected)) expect(row(data, key).workflowStatus).toBe(status);
  expect(JSON.stringify(data)).not.toMatch(/MANUAL OVERRIDE|FORGED|password|resetOtp|tokenVersion/);
  expect(row(data, 'changes').pendingCount).toBe(2);
  expect(row(data, 'processed').isActive).toBe(false);
  expect(row(data, 'completedSwap').requests.map((item) => item.status)).toEqual(['Completed', 'Opened (history)']);
  expect(data.summary.students).toBe(14);
  expect(data.summary.completed).toBe(3);
});

test('only the Coordinator can read the dashboard and no caller can overwrite its statuses', async () => {
  expect((await request(app).get('/api/pending-work')).status).toBe(401);
  for (const user of [fixture.advisor, fixture.administrator, fixture.openSwap, fixture.draft]) {
    expect((await request(app).get('/api/pending-work').set('Authorization', auth(user))).status).toBe(403);
  }
  expect((await request(app).get('/api/pending-work').set('Authorization', auth(fixture.coordinator))).status).toBe(200);
  for (const user of [fixture.advisor, fixture.coordinator]) {
    expect((await request(app).patch('/api/pending-work').set('Authorization', auth(user)).send({ workflowStatus: 'Processed' })).status).toBe(404);
  }
  expect((await request(app).post(`/api/students/${fixture.draft._id}/schedule-review`).set('Authorization', auth(fixture.advisor))
    .send({ status: 'Processed' })).status).toBe(400);
  expect((await getPendingWork()).students.find((student) => String(student._id) === String(fixture.draft._id)).workflowStatus).toBe('Draft');
});

test('actual review and processing commands change derived state, while a user-field overwrite does not', async () => {
  await User.updateOne({ _id: fixture.draft._id }, { workflowStatus: 'Processed', blockingStep: 'none' });
  expect(row(await getPendingWork(), 'draft').workflowStatus).toBe('Draft');
  const url = `/api/students/${fixture.draft._id}`;
  // Ready-for-review now requires real, reserved session assignments (requirements 79–80).
  const offering = await require('../src/models/CourseOffering').findOne({ term: fixture.term._id }).populate('course');
  offering.slots[0].assignedCount = 2;
  await offering.save();
  await Draft.updateOne({ student: fixture.draft._id }, { term: fixture.term._id, courses: [{
    course: offering.course._id, courseCode: offering.course.code, courseName: offering.course.name,
    category: offering.course.type, creditHours: offering.course.creditHours, assignedSlots: [offering.slots[0]._id],
  }] });
  expect((await request(app).post(`${url}/schedule-review`).set('Authorization', auth(fixture.advisor)).send({ status: 'Ready for Student Review' })).status).toBe(200);
  expect(row(await getPendingWork(), 'draft').workflowStatus).toBe('Ready for Student Review');
  await request(app).post(`${url}/schedule-review`).set('Authorization', auth(fixture.advisor)).send({ status: 'Approved' });
  expect(row(await getPendingWork(), 'draft').workflowStatus).toBe('Ready to Process');
  await request(app).post(`${url}/schedule-lifecycle`).set('Authorization', auth(fixture.advisor)).send({ action: 'processed' });
  expect(row(await getPendingWork(), 'draft')).toMatchObject({ workflowStatus: 'Processed', complete: true, blockingStep: null });
});

test('validates action records and refuses the legacy self-completion payload', async () => {
  await expect(Action.create({ student: fixture.openSwap._id, actor: fixture.openSwap._id, kind: 'review', state: 'Anything' })).rejects.toThrow();
  expect((await request(app).post('/api/schedule-swaps').set('Authorization', auth(fixture.noSchedule))
    .send({ targetGroupId: fixture.group._id, status: 'completed' })).status).toBe(400);
  // Dashboard derivation consumes action evidence; real two-student commands are integration-tested separately.
  await Action.create({ student: fixture.noSchedule._id, actor: fixture.noSchedule._id, kind: 'group_swap', state: 'open', term: fixture.group.term, targetGroup: fixture.group._id });
  expect(row(await getPendingWork(), 'noSchedule').workflowStatus).toBe('Swap Request Open');
  await Action.create({ student: fixture.noSchedule._id, actor: fixture.coordinator._id, kind: 'group_swap', state: 'completed', term: fixture.group.term, targetGroup: fixture.group._id });
  expect(row(await getPendingWork(), 'noSchedule').workflowStatus).toBe('Swap Completed');
});

test('pending changes take precedence and ownership follows the current Advisor', async () => {
  await Draft.updateOne({ student: fixture.changes._id }, { status: 'Processed' });
  await User.updateOne({ _id: fixture.changes._id }, { advisor: fixture.otherAdvisor._id });
  const student = row(await getPendingWork(), 'changes');
  expect(String(student.advisor._id)).toBe(String(fixture.otherAdvisor._id));
  expect(student.workflowStatus).toBe('Change Request Pending');
  expect(student.requests.filter((item) => item.pending)).toHaveLength(2);
  await Slot.updateOne({ _id: fixture.slot._id }, { status: 'Approved' });
  expect(row(await getPendingWork(), 'changes').pendingCount).toBe(1);
});

test('approval and settlement commands persist their evidence and advance the computed stage', async () => {
  const headers = { Authorization: auth(fixture.coordinator) };
  expect((await request(app).post(`/api/students/${fixture.approval._id}/extra-hours-decision`).set(headers)
    .send({ decision: 'Approved' })).status).toBe(200);
  expect(row(await getPendingWork(), 'approval').workflowStatus).toBe('Awaiting Payment Choice');
  expect((await request(app).post('/api/wallet/transactions').set(headers)
    .send({ studentId: fixture.approval._id, eventType: 'deferred_charge', amount: 100 })).status).toBe(201);
  expect(row(await getPendingWork(), 'approval').workflowStatus).toBe('Deferred to Next Installment');
  expect((await request(app).post('/api/wallet/transactions').set(headers)
    .send({ studentId: fixture.approval._id, eventType: 'payment', amount: 100, useWallet: false })).status).toBe(201);
  expect(row(await getPendingWork(), 'approval').workflowStatus).toBe('Ready to Process');
});

test('new draft cycles discard old review/settlement events and a rejected approval stays blocked', () => {
  const student = { _id: 's', fullName: 'Student', role: 'Advising Student', advisor: { _id: 'a' } };
  const actions = [{ kind: 'review', state: 'Approved', createdAt: '2026-01-01' }, { kind: 'draft', state: 'Draft', createdAt: '2026-02-01' }];
  expect(deriveStudentWork(student, { draft: { status: 'Draft' }, actions }).workflowStatus).toBe('Draft');
  expect(deriveStudentWork(student, { draft: { status: 'Draft', bachelorProject: { approvalStatus: 'Rejected' } } }).workflowStatus).toBe('Draft');
});

test('the extra-hours request decides approval and payment, ahead of older draft settlement fields', () => {
  const student = { _id: 's', fullName: 'Student', role: 'Advising Student', advisor: { _id: 'a' } };
  const draft = { status: 'Draft', settlementDecision: 'Deferred' }; // an older, stale draft-level decision
  const ehr = (decision, settlement = null) => [{ _id: 'r', code: 'EHR-1', requestedHours: 3, decision: { status: decision }, settlement: { status: settlement } }];
  const work = (extraHours) => deriveStudentWork(student, { draft, extraHours });
  expect(work(ehr('Pending'))).toMatchObject({ workflowStatus: 'Pending Approval', blockingStep: 'Coordinator must decide the extra-hours request' });
  expect(work(ehr('Approved', 'Awaiting Payment Choice'))).toMatchObject({ workflowStatus: 'Awaiting Payment Choice', blockingStep: 'Student must choose a payment option' });
  expect(work(ehr('Approved', 'Deferred to Next Installment')).workflowStatus).toBe('Deferred to Next Installment');
  expect(work(ehr('Approved', 'Paid')).workflowStatus).toBe('Ready to Process');
  // A withdrawn request no longer counts, so the draft's own fields decide again.
  expect(work(ehr('Withdrawn')).workflowStatus).toBe('Deferred to Next Installment');
});

test('a normal student status follows the newest swap request record, including Expired', () => {
  const student = { _id: 'n', fullName: 'Normal', role: 'Normal Student', standardScheduleGroup: 'g' };
  const swap = (status, updatedAt) => ({ status, updatedAt });
  expect(deriveStudentWork(student, { swaps: [swap('Expired', '2026-03-01')] })).toMatchObject({ workflowStatus: 'Swap Expired', blockingStep: null });
  expect(deriveStudentWork(student, { swaps: [swap('Open', '2026-03-01')], actions: [{ kind: 'group_swap', state: 'completed', createdAt: '2026-01-01' }] }))
    .toMatchObject({ workflowStatus: 'Swap Request Open', blockingStep: 'Waiting for a matching swap partner' });
  expect(deriveStudentWork(student, {}).workflowStatus).toBe('Schedule Assigned');
});
