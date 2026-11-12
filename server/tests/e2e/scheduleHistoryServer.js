// Test-only API harness: never reads .env or connects to the application database.
const express = require('express');
const mongoose = require('mongoose');
const createDatabase = require('../helpers/reminderDatabase');
const seed = require('../helpers/scheduleHistoryFixture');
process.env.JWT_SECRET = 'schedule-history-browser-tests-only';
process.env.CLIENT_URL = 'http://127.0.0.1:5178';
const app = require('../../src/app');
(async () => {
  const database = await createDatabase();
  await mongoose.connect(database.getUri());
  await seed();
  const harness = express();
  harness.use(express.json());
  harness.post('/__e2e/reset', async (_req, res) => {
    const fixture = await seed();
    res.json({ student: fixture.student._id, otherStudent: fixture.otherStudent._id, normal: fixture.normal._id });
  });
  let disposed = false;
  const dispose = async () => {
    if (disposed) return;
    await mongoose.disconnect(); await database.stop(); disposed = true;
  };
  harness.post('/__e2e/shutdown', async (_req, res) => { await dispose(); res.json({ ok: true }); });
  harness.use(app);
  const server = harness.listen(5004, '127.0.0.1', () => console.log('Isolated schedule-history API ready'));
  const close = async () => {
    await dispose(); server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve)); process.exit(0);
  };
  process.on('SIGINT', close); process.on('SIGTERM', close);
})().catch((error) => { console.error(error); process.exit(1); });
