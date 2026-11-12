// Isolated browser-test server. Does not load .env or use the application's DB.
const express = require('express');
const mongoose = require('mongoose');
const createDatabase = require('../helpers/reminderDatabase');
const seed = require('../helpers/pendingWorkFixture');
process.env.JWT_SECRET = 'pending-work-browser-tests-only';
process.env.CLIENT_URL = 'http://127.0.0.1:5177';
const app = require('../../src/app');

(async () => {
  const database = await createDatabase();
  await mongoose.connect(database.getUri());
  await seed();
  const harness = express();
  harness.use(express.json());
  harness.post('/__e2e/reset', async (_req, res) => {
    const fixture = await seed();
    res.json({ advisor: fixture.advisor._id, otherAdvisor: fixture.otherAdvisor._id, draft: fixture.draft._id });
  });
  harness.post('/__e2e/empty', async (_req, res) => {
    await require('../../src/models/User').deleteMany({ role: { $in: ['Normal Student', 'Advising Student'] } });
    res.json({ ok: true });
  });
  let disposed = false;
  const dispose = async () => {
    if (disposed) return;
    await mongoose.disconnect(); await database.stop(); disposed = true;
  };
  harness.post('/__e2e/shutdown', async (_req, res) => { await dispose(); res.json({ ok: true }); });
  harness.use(app);
  const server = harness.listen(5003, '127.0.0.1', () => console.log('Isolated pending-work API ready'));
  const close = async () => {
    await dispose(); server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve)); process.exit(0);
  };
  process.on('SIGINT', close); process.on('SIGTERM', close);
})().catch((error) => { console.error(error); process.exit(1); });
