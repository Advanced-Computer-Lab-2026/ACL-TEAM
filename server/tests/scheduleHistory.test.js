const mongoose = require('mongoose');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../src/app');
const createDatabase = require('./helpers/reminderDatabase');
const seed = require('./helpers/scheduleHistoryFixture');
const User = require('../src/models/User');
const Draft = require('../src/models/AdvisingScheduleDraft');
const Action = require('../src/models/WorkflowAction');
const { parseCsv } = require('../src/utils/courseCsv');
let database; let fixture;
jest.setTimeout(120000);
const auth = (user) => `Bearer ${jwt.sign({ id: user._id }, process.env.JWT_SECRET)}`;
const command = (action, reason, student = fixture.student, actor = fixture.advisor, extra = {}) => request(app)
  .post(`/api/students/${student._id}/schedule-lifecycle`).set('Authorization', auth(actor)).send({ action, reason, ...extra });
const history = (path = '/api/schedule-history', user = fixture.coordinator) => request(app).get(path).set('Authorization', auth(user));
beforeAll(async () => { process.env.JWT_SECRET = 'schedule-history-tests'; database = await createDatabase({ replicaSet: true }); await mongoose.connect(database.getUri()); });
beforeEach(async () => { fixture = await seed(); });
afterAll(async () => { await mongoose.disconnect(); if (database) await database.stop(); });

test('records processing/reopening/version history with trusted identity snapshots and reasons', async () => {
  expect((await command('processed', '', fixture.student, fixture.advisor, {
    scheduleVersion: 999, staff: { fullName: 'Forged actor' }, occurredAt: '2000-01-01',
  })).status).toBe(200);
  expect((await command('reopened', 'Fix tutorial group\n$keep this reason')).status).toBe(200);
  expect((await request(app).post(`/api/students/${fixture.student._id}/draft-schedule/ready`).set('Authorization', auth(fixture.advisor))).status).toBe(200);
  expect((await command('processed', '', fixture.student, fixture.coordinator)).status).toBe(200);
  await User.updateOne({ _id: fixture.advisor._id }, { fullName: 'Renamed Staff', email: 'renamed@guc.edu.eg', role: 'Administrator', isActive: false });
  await User.updateOne({ _id: fixture.student._id }, { fullName: 'Renamed Student', studentId: '70-99999', isActive: false });
  const response = await history(`/api/schedule-history/student/${fixture.student._id}`);
  expect(response.status).toBe(200);
  expect(response.body.total).toBe(3);
  const entries = response.body.entries.reverse();
  expect(entries.map((entry) => [entry.action, entry.scheduleVersion])).toEqual([['processed', 1], ['reopened', 1], ['processed', 2]]);
  expect(entries[0]).toMatchObject({ studentId: '70-12001', studentName: 'Farah History', legacy: false,
    staff: { fullName: 'Dr. Omar Hassan', email: 'advisor@guc.edu.eg', role: 'Advisor' } });
  expect(entries[1].reason).toBe('Fix tutorial group\n$keep this reason');
  expect(entries[2].staff).toMatchObject({ fullName: 'Salma Coordinator', role: 'Coordinator' });
  expect(Date.parse(entries[0].occurredAt)).toBeGreaterThan(Date.now() - 60000);
  const draft = await Draft.findOne({ student: fixture.student._id }).select('+lifecycleHistory').lean();
  expect(draft).toMatchObject({ status: 'Processed', scheduleVersion: 2 });
  expect(draft.lifecycleHistory).toHaveLength(3);
});

test('global scope includes all advising students, student scope stays isolated and normal students are excluded', async () => {
  await command('processed');
  await command('processed', '', fixture.otherStudent);
  await command('processed', '', fixture.normal, fixture.coordinator);
  expect((await history()).body.total).toBe(2);
  expect((await history('/api/schedule-history/student/70-12001')).body.total).toBe(1);
  expect((await history('/api/schedule-history/student/hana@student.guc.edu.eg')).body.entries[0].studentId).toBe('70-12002');
  expect((await history(`/api/schedule-history/student/${fixture.normal._id}`)).status).toBe(404);
  expect((await history('/api/schedule-history/student/not-a-student')).status).toBe(404);
  expect((await history('/api/schedule-history', fixture.administrator)).status).toBe(200);
});

test('limits history to Coordinator/Administrator and provides no public history writes', async () => {
  expect((await request(app).get('/api/schedule-history')).status).toBe(401);
  for (const user of [fixture.advisor, fixture.otherAdvisor, fixture.student, fixture.normal]) {
    expect((await history('/api/schedule-history', user)).status).toBe(403);
    expect((await history(`/api/schedule-history/student/${fixture.student._id}`, user)).status).toBe(403);
  }
  for (const method of ['post', 'patch', 'delete']) {
    expect((await request(app)[method]('/api/schedule-history').set('Authorization', auth(fixture.coordinator)).send({ action: 'processed' })).status).toBe(404);
  }
  expect((await command('processed', '', fixture.student, fixture.otherAdvisor)).status).toBe(404);
  expect((await command('processed', '', fixture.student, fixture.administrator)).status).toBe(403);
  expect((await history()).body.total).toBe(0);
});

test('rejects missing/oversized reasons and invalid actions without changing state or recording entries', async () => {
  for (const reason of ['', '  ', 'x'.repeat(2001)]) expect((await command('reopened', reason)).status).toBe(400);
  expect((await command('invented', '')).status).toBe(400);
  expect((await history()).body.total).toBe(0);
  expect((await Draft.findOne({ student: fixture.student._id })).status).toBe('Draft');
});

test('supports action, literal text and inclusive UTC date filters, and rejects malformed queries', async () => {
  await command('processed'); await command('reopened', 'Change lab');
  expect((await history('/api/schedule-history?action=reopened&search=OMAR')).body.total).toBe(1);
  expect((await history('/api/schedule-history?search=70-12001')).body.total).toBe(2);
  expect((await history('/api/schedule-history?search=%2E%2A')).body.total).toBe(0);
  const today = new Date().toISOString().slice(0, 10);
  expect((await history(`/api/schedule-history?from=${today}&to=${today}`)).body.total).toBe(2);
  expect((await history('/api/schedule-history?to=2000-01-01')).body.total).toBe(0);
  for (const query of ['page=0', 'page=NaN', 'action=edited', 'from=2026-02-30', 'from=2026-02-02&to=2026-01-01', 'search[x]=a']) {
    expect((await history(`/api/schedule-history?${query}`)).status).toBe(400);
  }
});

test('concurrent processing finalizes once and rejects duplicate commands', async () => {
  const responses = await Promise.all(Array.from({ length: 6 }, () => command('processed')));
  expect(responses.map((response) => response.status).sort()).toEqual([200, 409, 409, 409, 409, 409]);
  const draft = await Draft.findOne({ student: fixture.student._id }).select('+lifecycleHistory').lean();
  expect(draft.scheduleVersion).toBe(1);
  expect(draft.lifecycleHistory.map((entry) => entry.scheduleVersion)).toEqual([1]);
  expect((await history()).body.total).toBe(1);
});

test('Req 124: combines action and inclusive UTC date boundaries for both viewer roles and scopes', async () => {
  await Action.insertMany([
    ['2026-11-10T23:59:59.999Z', 'processed', fixture.student],
    ['2026-11-11T00:00:00.000Z', 'processed', fixture.student],
    ['2026-11-11T23:59:59.999Z', 'reopened', fixture.student],
    ['2026-11-12T00:00:00.000Z', 'processed', fixture.student],
    ['2026-11-11T12:00:00.000Z', 'processed', fixture.otherStudent],
  ].map(([createdAt, state, student]) => ({ student: student._id, actor: fixture.advisor._id, kind: 'processing', state, createdAt })));
  for (const viewer of [fixture.coordinator, fixture.administrator]) {
    const dates = 'from=2026-11-11&to=2026-11-11';
    expect((await history(`/api/schedule-history?${dates}`, viewer)).body.total).toBe(3);
    expect((await history(`/api/schedule-history?${dates}&action=processed`, viewer)).body.total).toBe(2);
    const scoped = (await history(`/api/schedule-history/student/${fixture.student._id}?${dates}&action=reopened`, viewer)).body;
    expect(scoped.total).toBe(1);
    expect(scoped.entries[0].occurredAt).toBe('2026-11-11T23:59:59.999Z');
    expect((await history('/api/schedule-history?to=2026-11-10', viewer)).body.total).toBe(1);
    expect((await history('/api/schedule-history?from=2026-11-12', viewer)).body.total).toBe(1);
  }
});

test('Req 125: searches student IDs and recorded staff names/emails while preserving filters and student scope', async () => {
  await command('processed'); await command('reopened', 'Fix lab');
  await command('processed', '', fixture.otherStudent, fixture.coordinator);
  await User.updateOne({ _id: fixture.advisor._id }, { fullName: 'New Name', email: 'new@guc.edu.eg' });
  for (const viewer of [fixture.coordinator, fixture.administrator]) {
    for (const search of ['70-12001', 'omar HASS', 'ADVISOR@GUC.EDU.EG', '  Dr. Omar Hassan  ']) {
      const { body, status } = await history(`/api/schedule-history?search=${encodeURIComponent(search)}`, viewer);
      expect(status).toBe(200); expect(body.total).toBe(2);
      expect(body.entries.every((entry) => entry.studentId === '70-12001')).toBe(true);
    }
    expect((await history('/api/schedule-history?search=Salma', viewer)).body.total).toBe(1);
    expect((await history(`/api/schedule-history/student/${fixture.otherStudent._id}?search=Omar`, viewer)).body.total).toBe(0);
    const today = new Date().toISOString().slice(0, 10);
    expect((await history(`/api/schedule-history?search=Omar&action=reopened&from=${today}&to=${today}`, viewer)).body.total).toBe(1);
    for (const search of ['.*', '[', 'nonexistent@guc.edu.eg', 'new@guc.edu.eg']) {
      expect((await history(`/api/schedule-history?search=${encodeURIComponent(search)}`, viewer)).body.total).toBe(0);
    }
  }
});

test('does not change the schedule or create a workflow entry if the atomic history write fails', async () => {
  const spy = jest.spyOn(Draft, 'findOneAndUpdate').mockRejectedValueOnce(new Error('Test write failure'));
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try { expect((await command('processed')).status).toBe(500); }
  finally { spy.mockRestore(); log.mockRestore(); }
  expect((await Draft.findOne({ student: fixture.student._id })).status).toBe('Draft');
  expect(await Action.countDocuments({ kind: 'processing' })).toBe(0);
  expect((await history()).body.total).toBe(0);
});

test('preserves earlier workflow events without inventing missing version/reason snapshots', async () => {
  await Action.create({ student: fixture.student._id, actor: fixture.advisor._id, kind: 'processing', state: 'reopened' });
  await command('processed');
  const { body } = await history();
  expect(body.total).toBe(2);
  expect(body.entries.find((entry) => entry.legacy)).toMatchObject({ action: 'reopened', scheduleVersion: null, reason: '', staff: { fullName: 'Dr. Omar Hassan' } });
});

test('opening a draft preserves history and ordinary draft responses do not expose the audit trail', async () => {
  await command('processed');
  expect((await request(app).post(`/api/students/${fixture.student._id}/open-draft-schedule`)
    .set('Authorization', auth(fixture.advisor))).status).toBe(409);
  await command('reopened', 'Revise the final timetable');
  const response = await request(app).post(`/api/students/${fixture.student._id}/open-draft-schedule`)
    .set('Authorization', auth(fixture.advisor));
  expect(response.status).toBe(200);
  expect(response.body.draft).not.toHaveProperty('lifecycleHistory');
  const draft = await Draft.findOne({ student: fixture.student._id });
  draft.paymentChoice = 'Cash';
  await draft.save();
  expect((await history()).body.total).toBe(2);
  expect((await request(app).post(`/api/students/${fixture.student._id}/draft-schedule/ready`).set('Authorization', auth(fixture.advisor))).status).toBe(200);
  expect((await command('processed')).status).toBe(200);
  expect((await history()).body.entries[0].scheduleVersion).toBe(2);
});

test('paginates deterministically with newest entries first', async () => {
  const now = new Date();
  await Action.insertMany(Array.from({ length: 23 }, (_, index) => ({ student: fixture.student._id, actor: fixture.advisor._id,
    kind: 'processing', state: 'processed', createdAt: new Date(now.getTime() - index * 1000) })));
  const one = (await history()).body; const two = (await history('/api/schedule-history?page=2')).body;
  expect(one.total).toBe(23); expect(one.entries).toHaveLength(20); expect(two.entries).toHaveLength(3);
  expect(new Set([...one.entries, ...two.entries].map((entry) => entry._id)).size).toBe(23);
  expect(Date.parse(one.entries[19].occurredAt)).toBeGreaterThan(Date.parse(two.entries[0].occurredAt));
});

test('Req 126: CSV export shares filters, scope and viewer permissions and includes every matching page', async () => {
  await Action.insertMany(Array.from({ length: 23 }, (_, index) => ({ student: fixture.student._id, actor: fixture.advisor._id,
    kind: 'processing', state: 'processed', createdAt: new Date(`2026-11-11T12:00:${String(index).padStart(2, '0')}.000Z`) })));
  await command('processed', '', fixture.otherStudent, fixture.coordinator);
  for (const viewer of [fixture.coordinator, fixture.administrator]) {
    const response = await history('/api/schedule-history/export?search=OMAR&action=processed&from=2026-11-11&to=2026-11-11&page=2', viewer);
    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/^text\/csv; charset=utf-8/);
    expect(response.headers['content-disposition']).toMatch(/attachment; filename="schedule-history-all-students-.*\.csv"/);
    expect(response.headers['cache-control']).toBe('no-store');
    const { rows, unterminatedQuote } = parseCsv(response.text);
    expect(unterminatedQuote).toBe(false); expect(rows).toHaveLength(24);
    expect(rows[0]).toEqual(['Student ID', 'Student name', 'Action', 'Schedule version', 'Staff full name',
      'Staff GUC email', 'Staff role', 'Date and time (UTC)', 'Reopening reason', 'Record source']);
    expect(rows.slice(1).every((row) => row[0] === '70-12001' && row[2] === 'Processed')).toBe(true);
    expect(rows[1][7]).toBe('2026-11-11T12:00:22.000Z');
    expect(rows[23][7]).toBe('2026-11-11T12:00:00.000Z');
    const scoped = await history(`/api/schedule-history/student/${fixture.otherStudent._id}/export`, viewer);
    expect(parseCsv(scoped.text).rows).toHaveLength(2);
    expect(scoped.headers['content-disposition']).toContain('schedule-history-70-12002-');
    expect(parseCsv(scoped.text).rows[1]).toEqual(['70-12002', 'Hana History', 'Processed', '1', 'Salma Coordinator',
      'coordinator@guc.edu.eg', 'Coordinator', expect.any(String), 'Not applicable', 'Recorded at action time']);
  }
  expect((await request(app).get('/api/schedule-history/export')).status).toBe(401);
  for (const viewer of [fixture.advisor, fixture.student, fixture.normal]) {
    expect((await history('/api/schedule-history/export', viewer)).status).toBe(403);
    expect((await history(`/api/schedule-history/student/${fixture.student._id}/export`, viewer)).status).toBe(403);
  }
  expect((await history(`/api/schedule-history/student/${fixture.normal._id}/export`)).status).toBe(404);
  expect((await history('/api/schedule-history/export?from=2026-02-30')).status).toBe(400);
  expect(parseCsv((await history('/api/schedule-history/export?search=no-match')).text).rows).toHaveLength(1);
});

test('Req 126: CSV preserves Unicode, multiline reasons and quotes, and neutralizes spreadsheet formulas', async () => {
  await User.updateOne({ _id: fixture.advisor._id }, { fullName: '=HYPERLINK("example")' });
  const reason = 'Change "lab", please\nسبب إعادة الفتح';
  await command('processed');
  await command('reopened', reason);
  await request(app).post(`/api/students/${fixture.student._id}/draft-schedule/ready`).set('Authorization', auth(fixture.advisor));
  await command('processed');
  await command('reopened', '=1+1');
  const { rows, unterminatedQuote } = parseCsv((await history('/api/schedule-history/export?action=reopened')).text);
  expect(unterminatedQuote).toBe(false); expect(rows).toHaveLength(3);
  expect(rows[1][4]).toBe('\'=HYPERLINK("example")');
  expect(rows[1][8]).toBe("'=1+1");
  expect(rows[2][8]).toBe(reason);
  expect(rows.slice(1).every((row) => row.length === rows[0].length)).toBe(true);
});
