const createReminderDatabase = require('./helpers/reminderDatabase');
const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../src/app');
const User = require('../src/models/User');
const Term = require('../src/models/Term');
const Draft = require('../src/models/AdvisingScheduleDraft');
const Notification = require('../src/models/Notification');
const { seedReminderFixture } = require('./helpers/advisingReminderFixture');
const { effectiveDeadline, reminderSnapshot, scopeSnapshot, pendingAdvisingReminder, sendAdvisingReminders,
  startAdvisingReminderScheduler } = require('../src/services/advisingReminderService');

jest.setTimeout(120000);
let mongo;
let fixture;
const now = new Date('2026-11-11T10:00:00Z');
const auth = (user) => `Bearer ${jwt.sign({ id: user._id, tokenVersion: 0 }, process.env.JWT_SECRET)}`;
beforeAll(async () => {
  process.env.JWT_SECRET = 'isolated-reminder-test-secret';
  mongo = await createReminderDatabase();
  await mongoose.connect(mongo.getUri(), { dbName: 'reminder-tests' });
  await Promise.all([User.init(), Term.init(), Draft.init(), Notification.init()]);
});
beforeEach(async () => { fixture = await seedReminderFixture(now); });
afterAll(async () => { await mongoose.disconnect(); if (mongo) await mongo.stop(); });

test('uses current assignments, includes not-started and reopened schedules, excludes processed and inactive accounts', async () => {
  const snapshot = await reminderSnapshot(now);
  expect(scopeSnapshot(snapshot, fixture.advisor).schedules.map((s) => s.fullName)).toEqual(['Ada Open', 'Basil Not Started']);
  expect(scopeSnapshot(snapshot, fixture.otherAdvisor).schedules.map((s) => s.fullName)).toEqual(['Dina Other Advisor', 'Iris Reassigned']);
  expect(scopeSnapshot(snapshot, fixture.coordinator).openCount).toBe(4);
});

test('delivers daily reminders privately and atomically deduplicates concurrent workers and restarts', async () => {
  await Promise.all([sendAdvisingReminders(now), sendAdvisingReminders(now), sendAdvisingReminders(now)]);
  expect(await Notification.countDocuments({})).toBe(3);
  const item = await Notification.findOne({ user: fixture.advisor._id });
  expect(item.message).toContain('2 assigned schedules remain open');
  item.read = true;
  await item.save();
  await sendAdvisingReminders(now);
  expect((await Notification.findById(item._id)).read).toBe(true);
  await sendAdvisingReminders(new Date(now.getTime() + 86400000));
  expect(await Notification.countDocuments({})).toBe(6);
});

test('sends nothing outside the final seven days, at/past an exact deadline, or without a term', async () => {
  expect(await sendAdvisingReminders(new Date(now.getTime() - 5 * 86400000))).toBe(0);
  expect(await sendAdvisingReminders(fixture.term.advisingDeadline)).toBe(0);
  expect(await sendAdvisingReminders(new Date(fixture.term.advisingDeadline.getTime() + 1))).toBe(0);
  await Term.deleteMany({});
  expect((await reminderSnapshot(now)).term).toBeNull();
  expect(await sendAdvisingReminders(now)).toBe(0);
});

test('includes a date-only deadline through the end of its UTC day and starts at seven days', async () => {
  expect(effectiveDeadline('2026-11-11').toISOString()).toBe('2026-11-11T23:59:59.999Z');
  expect(effectiveDeadline(now).toISOString()).toBe(now.toISOString());
  await Term.updateOne({ _id: fixture.term._id }, { advisingDeadline: '2026-11-11' });
  expect(await sendAdvisingReminders(now)).toBe(3);
  expect((await reminderSnapshot(new Date('2026-11-12T00:00:00Z'))).term).toBeNull();
  await Notification.deleteMany({});
  await Term.updateOne({ _id: fixture.term._id }, { advisingDeadline: new Date(now.getTime() + 7 * 86400000) });
  expect(await sendAdvisingReminders(now)).toBe(3);
});

test('selects the next valid deadline when a timed deadline expired earlier today', async () => {
  await Term.create({ ...fixture.term.toObject(), _id: new mongoose.Types.ObjectId(), name: 'Spring',
    advisingDeadline: new Date(now.getTime() - 3600000) });
  expect(String((await reminderSnapshot(now)).term._id)).toBe(String(fixture.term._id));
});

test('stops reminding after processing and resumes after reopening on a later day', async () => {
  await Draft.updateMany({}, { status: 'Processed' });
  await Draft.create({ student: fixture.notStarted._id, advisor: fixture.advisor._id, status: 'Processed' });
  expect(await sendAdvisingReminders(now)).toBe(0);
  await Draft.updateOne({ student: fixture.open._id }, { status: 'Reopened' });
  expect(await sendAdvisingReminders(new Date(now.getTime() + 86400000))).toBe(2);
});

test('moves reminder ownership to the current advisor after reassignment', async () => {
  await User.updateOne({ _id: fixture.open._id }, { advisor: fixture.otherAdvisor._id });
  const snapshot = await reminderSnapshot(now);
  expect(scopeSnapshot(snapshot, fixture.advisor).openCount).toBe(1);
  expect(scopeSnapshot(snapshot, fixture.otherAdvisor).openCount).toBe(3);
});

test('pending-approval schedules remain open until they are processed', async () => {
  await Draft.updateOne({ student: fixture.open._id }, { status: 'Pending Approval' });
  const own = scopeSnapshot(await reminderSnapshot(now), fixture.advisor);
  expect(own.openCount).toBe(2);
  expect(own.schedules[0].status).toBe('Pending Approval');
});

test('deadline changes can produce a new reminder without erasing read history', async () => {
  await sendAdvisingReminders(now);
  await Term.updateOne({ _id: fixture.term._id }, { advisingDeadline: new Date(now.getTime() + 2 * 86400000) });
  expect(await sendAdvisingReminders(now)).toBe(3);
  expect(await Notification.countDocuments({})).toBe(6);
});

test('popup requires login and advisor/coordinator roles; notifications remain private', async () => {
  // API uses real wall time; create its fixture relative to that clock.
  fixture = await seedReminderFixture();
  expect((await request(app).get('/api/advising-reminders')).status).toBe(401);
  for (const user of [fixture.open, fixture.normal, fixture.administrator]) {
    expect((await request(app).get('/api/advising-reminders').set('Authorization', auth(user))).status).toBe(403);
  }
  const missing = await request(app).get('/api/advising-reminders').set('Authorization', auth(fixture.advisor));
  expect(missing.body).toBeNull();
  await sendAdvisingReminders();
  const own = await request(app).get('/api/advising-reminders').set('Authorization', auth(fixture.advisor));
  expect(own.status).toBe(200);
  expect(own.body.openCount).toBe(2);
  expect(own.body.notification.user).toBe(String(fixture.advisor._id));
  const all = await request(app).get('/api/advising-reminders').set('Authorization', auth(fixture.coordinator));
  expect(all.body.openCount).toBe(4);
  await sendAdvisingReminders();
  const notifications = await request(app).get('/api/notifications?category=advising_deadline').set('Authorization', auth(fixture.advisor));
  expect(notifications.body).toHaveLength(1);
  const privateId = (await Notification.findOne({ user: fixture.coordinator._id }))._id;
  expect((await request(app).patch(`/api/notifications/${privateId}/read`).set('Authorization', auth(fixture.advisor))).status).toBe(404);
  await request(app).patch(`/api/notifications/${own.body.notification._id}/read`).set('Authorization', auth(fixture.advisor));
  expect((await request(app).get('/api/advising-reminders').set('Authorization', auth(fixture.advisor))).body).toBeNull();
});

test('popup uses live open schedules and hides obsolete, expired or already-read reminders', async () => {
  await sendAdvisingReminders(now);
  expect((await pendingAdvisingReminder(fixture.advisor, now)).openCount).toBe(2);
  await Draft.updateOne({ student: fixture.open._id }, { status: 'Processed' });
  expect((await pendingAdvisingReminder(fixture.advisor, now)).schedules.map((s) => s.fullName)).toEqual(['Basil Not Started']);
  await User.updateOne({ _id: fixture.notStarted._id }, { advisor: fixture.otherAdvisor._id });
  expect(await pendingAdvisingReminder(fixture.advisor, now)).toBeNull();
  expect(await pendingAdvisingReminder(fixture.coordinator, new Date(now.getTime() + 86400000))).toBeNull();
  expect(await pendingAdvisingReminder(fixture.coordinator, fixture.term.advisingDeadline)).toBeNull();
  await Term.updateOne({ _id: fixture.term._id }, { advisingDeadline: new Date(now.getTime() + 2 * 86400000) });
  expect(await pendingAdvisingReminder(fixture.coordinator, now)).toBeNull();
  await sendAdvisingReminders(now);
  expect((await pendingAdvisingReminder(fixture.coordinator, now)).openCount).toBe(3);
});

test('background scheduler catches up without browser requests', async () => {
  fixture = await seedReminderFixture();
  const stop = startAdvisingReminderScheduler({ intervalMs: 25 });
  try {
    const end = Date.now() + 5000;
    while (await Notification.countDocuments({}) < 3 && Date.now() < end) await new Promise((resolve) => setTimeout(resolve, 25));
    expect(await Notification.countDocuments({})).toBe(3);
  } finally { await stop(); }
});
