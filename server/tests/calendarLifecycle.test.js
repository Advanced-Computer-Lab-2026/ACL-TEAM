const request = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const Term = require('../src/models/Term');
const CourseRegistration = require('../src/models/CourseRegistration');
const CalendarConnection = require('../src/models/CalendarConnection');
const CalendarOAuthState = require('../src/models/CalendarOAuthState');
const { withCalendarLock } = require('../src/services/calendarLockService');
const app = require('../src/app');

jest.mock('../src/models/User', () => ({ findById: jest.fn() }));
jest.mock('../src/models/Term', () => ({ findOne: jest.fn() }));
jest.mock('../src/models/CourseRegistration', () => ({ find: jest.fn() }));
jest.mock('../src/models/AdvisingScheduleDraft', () => ({ findOne: () => ({ lean: async () => null }) }));
jest.mock('../src/models/CalendarConnection', () => ({
  findOne: jest.fn(), findOneAndUpdate: jest.fn(), updateOne: jest.fn(), deleteOne: jest.fn(),
}));
jest.mock('../src/models/CalendarOAuthState', () => ({ create: jest.fn(), findOne: jest.fn(), findOneAndDelete: jest.fn(), deleteMany: jest.fn() }));
jest.mock('../src/services/calendarLockService', () => ({ withCalendarLock: jest.fn() }));

const originalFetch = global.fetch;
const endpoint = '/api/calendar/google';
const studentId = '64b0000000000000000000aa';
const termId = '64b0000000000000000000bb';
const reply = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => structuredClone(body) });
let student;
let attempt;
let connection;
let remoteEvents;
let revocationFails;

const bearer = () => `Bearer ${jwt.sign({ id: studentId, tokenVersion: 0 }, process.env.JWT_SECRET)}`;
async function connect() {
  const start = await request(app).post(`${endpoint}/connect`).set('Authorization', bearer());
  expect(start.status).toBe(200);
  const state = new URL(start.body.authorizationUrl).searchParams.get('state');
  const result = await request(app).get(`${endpoint}/callback`).query({ state, code: 'google-code' })
    .set('Cookie', start.headers['set-cookie'][0].split(';')[0]);
  expect(result.status).toBe(200);
  return result;
}

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(process.env, { JWT_SECRET: 'calendar-test-jwt', GOOGLE_CALENDAR_CLIENT_ID: 'client',
    GOOGLE_CALENDAR_CLIENT_SECRET: 'secret', GOOGLE_CALENDAR_TOKEN_ENCRYPTION_KEY: 'ab'.repeat(32),
    GOOGLE_CALENDAR_REDIRECT_URI: 'http://localhost:5000/api/calendar/google/callback', CLIENT_URL: 'http://localhost:5173' });
  student = { _id: studentId, role: 'Normal Student', isActive: true, tokenVersion: 0, scheduleStatus: 'Processed' };
  attempt = null; connection = null; remoteEvents = new Map(); revocationFails = false;
  withCalendarLock.mockImplementation((_student, work) => work({ renew: async () => {} }));
  User.findById.mockImplementation(() => ({ select: async () => student }));
  Term.findOne.mockReturnValue({ sort: () => ({ lean: async () => ({ _id: termId, name: 'Winter',
    academicYear: '2026/2027', teachingStart: '2026-10-01', teachingEnd: '2027-01-31' }) }) });
  CourseRegistration.find.mockReturnValue({ populate: () => ({ lean: async () => [{ assignedSlots: ['slot1'], offering: {
    _id: 'offering1', term: termId, course: { code: 'CSEN 701', name: 'Embedded Systems' }, instructors: ['Dr. Teacher'],
    slots: [{ _id: 'slot1', type: 'Lecture', day: 'Saturday', startTime: '08:15', endTime: '09:45', room: 'C7' }],
  } }] }) });
  CalendarOAuthState.create.mockImplementation(async (value) => { attempt = value; return value; });
  CalendarOAuthState.findOne.mockImplementation((filter) => ({ select: async () => {
    if (!attempt || attempt.stateHash !== filter.stateHash || attempt.browserHash !== filter.browserHash
      || attempt.expiresAt <= filter.expiresAt.$gt) return null;
    return { student: attempt.student };
  } }));
  CalendarOAuthState.findOneAndDelete.mockImplementation((filter) => ({ select: async () => {
    if (!attempt || attempt.stateHash !== filter.stateHash || attempt.browserHash !== filter.browserHash
      || attempt.expiresAt <= filter.expiresAt.$gt) return null;
    const result = attempt; attempt = null; return result;
  } }));
  CalendarOAuthState.deleteMany.mockImplementation(async () => { attempt = null; });
  CalendarConnection.findOne.mockImplementation((filter) => {
    expect(filter).toEqual({ student: studentId, provider: 'google' });
    const query = { select: jest.fn().mockReturnThis(), lean: async () => connection && structuredClone(connection) };
    return query;
  });
  CalendarConnection.findOneAndUpdate.mockImplementation(async (filter, update) => {
    connection = { ...(connection || { _id: 'connection1', ...filter }), ...update.$set };
    return connection;
  });
  CalendarConnection.updateOne.mockImplementation(async (_filter, update) => {
    Object.assign(connection, update.$set); return { matchedCount: 1 };
  });
  CalendarConnection.deleteOne.mockImplementation(async () => { connection = null; });
  global.fetch = jest.fn().mockImplementation(async (address, options = {}) => {
    const url = new URL(address);
    if (url.pathname === '/token') return reply(200, { access_token: 'access-secret', refresh_token: 'refresh-secret',
      token_type: 'Bearer', expires_in: 3600, scope: 'openid email https://www.googleapis.com/auth/calendar.app.created' });
    if (url.pathname === '/v1/userinfo') return reply(200, { sub: 'google-account', email: 'student@gmail.com', email_verified: true });
    if (url.pathname === '/revoke') return reply(revocationFails ? 500 : 200, {});
    const method = options.method || 'GET';
    const body = options.body ? JSON.parse(options.body) : null;
    if (url.pathname === '/calendar/v3/calendars') return reply(200, { id: 'dedicated-calendar' });
    if (url.pathname.endsWith('/dedicated-calendar')) return reply(200, { id: 'dedicated-calendar' });
    if (url.pathname.endsWith('/events')) {
      if (method === 'GET') return reply(200, { items: [...remoteEvents.values()] });
      if (remoteEvents.has(body.id)) return reply(409, {});
      remoteEvents.set(body.id, body); return reply(200, body);
    }
    const eventId = url.pathname.split('/').pop();
    if (method === 'PUT') { remoteEvents.set(eventId, { ...body, id: eventId }); return reply(200, body); }
    if (method === 'DELETE') { remoteEvents.delete(eventId); return reply(204); }
    return reply(404, {});
  });
});
afterEach(() => { global.fetch = originalFetch; });

test.each(['Normal Student', 'Advising Student'])('%s can connect, inspect status, sync twice and disconnect through the real backend services', async (role) => {
  student.role = role;
  expect((await connect()).body.connected).toBe(true);
  expect(connection.encryptedTokens).not.toContain('access-secret');
  const status = await request(app).get(`${endpoint}/status`).set('Authorization', bearer());
  expect(status.body).toMatchObject({ connected: true, scheduleReady: true, email: 'student@gmail.com', timeZone: 'Africa/Cairo' });
  expect(status.text).not.toContain(connection.encryptedTokens);
  const first = await request(app).post(`${endpoint}/sync`).set('Authorization', bearer())
    .send({ student: 'another-student', calendarId: 'primary' });
  expect(first.status).toBe(200);
  expect(first.body).toMatchObject({ created: 1, eventCount: 1, calendarId: 'dedicated-calendar' });
  const second = await request(app).post(`${endpoint}/sync`).set('Authorization', bearer());
  expect(second.status).toBe(200);
  expect(second.body.updated).toBe(1);
  expect(remoteEvents.size).toBe(1);
  expect([...remoteEvents.values()][0].description).toContain('Dr. Teacher');
  const disconnect = await request(app).delete(`${endpoint}/connection`).set('Authorization', bearer());
  expect(disconnect.status).toBe(200);
  expect(disconnect.body).toMatchObject({ connected: false, revoked: true, eventsPreserved: true });
  expect(connection).toBeNull();
  expect(remoteEvents.size).toBe(1);
  expect((await request(app).get(`${endpoint}/status`).set('Authorization', bearer())).body.connected).toBe(false);
});

test.each([['get', '/status'], ['post', '/sync'], ['delete', '/connection']])('%s %s requires authentication', async (method, path) => {
  expect((await request(app)[method](`${endpoint}${path}`)).status).toBe(401);
  expect(global.fetch).not.toHaveBeenCalled();
});

test.each(['Advisor', 'Coordinator', 'Administrator'])('staff role %s cannot read or mutate a student connection', async (role) => {
  student.role = role;
  for (const [method, path] of [['get', '/status'], ['post', '/sync'], ['delete', '/connection']]) {
    expect((await request(app)[method](`${endpoint}${path}`).set('Authorization', bearer())).status).toBe(403);
  }
  expect(CalendarConnection.findOne).not.toHaveBeenCalled();
  expect(global.fetch).not.toHaveBeenCalled();
});

test('an unprocessed schedule fails before any Google mutation', async () => {
  await connect(); global.fetch.mockClear();
  student.scheduleStatus = 'Open draft';
  expect((await request(app).get(`${endpoint}/status`).set('Authorization', bearer())).body.scheduleReady).toBe(false);
  expect((await request(app).post(`${endpoint}/sync`).set('Authorization', bearer())).status).toBe(409);
  expect(global.fetch).not.toHaveBeenCalled();
});

test('sync requires a saved connection', async () => {
  expect((await request(app).post(`${endpoint}/sync`).set('Authorization', bearer())).status).toBe(409);
  expect(global.fetch).not.toHaveBeenCalled();
});

test('disconnect invalidates pending authorizations even if no connection exists', async () => {
  const start = await request(app).post(`${endpoint}/connect`).set('Authorization', bearer());
  const state = new URL(start.body.authorizationUrl).searchParams.get('state');
  expect((await request(app).delete(`${endpoint}/connection`).set('Authorization', bearer())).status).toBe(200);
  const response = await request(app).get(`${endpoint}/callback`).query({ state, code: 'code' })
    .set('Cookie', start.headers['set-cookie'][0].split(';')[0]);
  expect(response.status).toBe(400);
  expect(global.fetch).not.toHaveBeenCalled();
});

test('revocation failure retains the connection and does not claim disconnection', async () => {
  await connect(); revocationFails = true;
  const result = await request(app).delete(`${endpoint}/connection`).set('Authorization', bearer());
  expect(result.status).toBe(502);
  expect(connection).not.toBeNull();
  expect(result.body.connected).toBeUndefined();
});

test('conflicting calendar operations return 409 without contacting Google', async () => {
  withCalendarLock.mockRejectedValueOnce(Object.assign(new Error('Another operation is running'), { status: 409 }));
  expect((await request(app).post(`${endpoint}/sync`).set('Authorization', bearer())).status).toBe(409);
  expect(global.fetch).not.toHaveBeenCalled();
});

test('credentialed CORS preflight allows the configured frontend', async () => {
  const result = await request(app).options(`${endpoint}/connect`).set('Origin', 'http://localhost:5173')
    .set('Access-Control-Request-Method', 'POST').set('Access-Control-Request-Headers', 'authorization,content-type');
  expect(result.status).toBe(204);
  expect(result.headers['access-control-allow-origin']).toBe('http://localhost:5173');
  expect(result.headers['access-control-allow-credentials']).toBe('true');
});

test('CORS does not expose credentials to an unrelated origin', async () => {
  const result = await request(app).get(`${endpoint}/status`).set('Origin', 'https://unrelated.example')
    .set('Authorization', bearer());
  expect(result.headers['access-control-allow-origin']).toBeUndefined();
});

test('status exposes configuration state without credentials or provider calls', async () => {
  delete process.env.GOOGLE_CALENDAR_TOKEN_ENCRYPTION_KEY;
  const result = await request(app).get(`${endpoint}/status`).set('Authorization', bearer());
  expect(result.status).toBe(200);
  expect(result.body).toMatchObject({ configured: false, connected: false });
  expect(global.fetch).not.toHaveBeenCalled();
});
