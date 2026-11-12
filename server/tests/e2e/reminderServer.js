// Standalone test server. Never loads .env or connects to an existing database.
const express = require('express');
const mongoose = require('mongoose');
const createReminderDatabase = require('../helpers/reminderDatabase');
process.env.JWT_SECRET = 'disposable-reminder-e2e-only';
process.env.CLIENT_URL = 'http://127.0.0.1:5176';
const app = require('../../src/app');
const Term = require('../../src/models/Term');
const Draft = require('../../src/models/AdvisingScheduleDraft');
const { seedReminderFixture } = require('../helpers/advisingReminderFixture');
const { startAdvisingReminderScheduler } = require('../../src/services/advisingReminderService');

(async () => {
  const mongo = await createReminderDatabase();
  await mongoose.connect(mongo.getUri(), { dbName: 'reminder-browser-e2e' });
  let fixture = await seedReminderFixture();
  let stop = startAdvisingReminderScheduler({ intervalMs: 200 });
  const harness = express();
  harness.use(express.json());
  harness.post('/__e2e/reset', async (_req, res) => {
    await stop();
    fixture = await seedReminderFixture();
    stop = startAdvisingReminderScheduler({ intervalMs: 200 });
    res.json({ studentId: fixture.open._id });
  });
  harness.post('/__e2e/deadline', async (req, res) => {
    await stop();
    if (req.body.missing) await Term.deleteMany({});
    else await Term.updateOne({ _id: fixture.term._id }, { advisingDeadline: req.body.deadline });
    stop = startAdvisingReminderScheduler({ intervalMs: 200 });
    res.json({ ok: true });
  });
  harness.post('/__e2e/process-all', async (_req, res) => {
    await Draft.updateMany({}, { status: 'Processed' });
    await Draft.findOneAndUpdate({ student: fixture.notStarted._id },
      { $set: { advisor: fixture.advisor._id, status: 'Processed' } }, { upsert: true });
    res.json({ ok: true });
  });
  let disposed = false;
  const dispose = async () => {
    if (disposed) return;
    await stop();
    await mongoose.disconnect();
    await mongo.stop();
    disposed = true;
  };
  // Playwright's Windows process shutdown does not guarantee SIGTERM delivery.
  harness.post('/__e2e/shutdown', async (_req, res) => {
    await dispose();
    res.json({ ok: true });
  });
  harness.use(app);
  const server = harness.listen(5002, '127.0.0.1', () => console.log('Isolated reminder E2E API ready'));
  const close = async () => {
    await dispose();
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    process.exit(0);
  };
  process.on('SIGTERM', close);
  process.on('SIGINT', close);
})().catch((error) => { console.error(error); process.exit(1); });
