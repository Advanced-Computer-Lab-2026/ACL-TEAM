const crypto = require('crypto');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const CalendarOAuthState = require('../src/models/CalendarOAuthState');
const app = require('../src/app');

jest.mock('../src/models/User', () => ({ findById: jest.fn() }));
jest.mock('../src/models/CalendarOAuthState', () => ({ create: jest.fn() }));

const STUDENT_ID = '64b0000000000000000000aa';
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');
const endpoint = '/api/calendar/google/connect';

function loginAs(role = 'Normal Student', extra = {}) {
  const user = { _id: STUDENT_ID, role, isActive: true, tokenVersion: 0, ...extra };
  User.findById.mockReturnValue({ select: jest.fn().mockResolvedValue(user) });
  return `Bearer ${jwt.sign({ id: STUDENT_ID, tokenVersion: 0 }, process.env.JWT_SECRET)}`;
}

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(process.env, {
    JWT_SECRET: 'calendar-connect-test-secret',
    GOOGLE_CALENDAR_CLIENT_ID: 'example-client-id',
    GOOGLE_CALENDAR_CLIENT_SECRET: 'server-only-client-secret',
    GOOGLE_CALENDAR_TOKEN_ENCRYPTION_KEY: 'ab'.repeat(32),
    GOOGLE_CALENDAR_REDIRECT_URI: 'http://localhost:5000/api/calendar/google/callback',
  });
  CalendarOAuthState.create.mockResolvedValue({});
});

test('requires a signed-in user before creating an OAuth attempt', async () => {
  expect((await request(app).post(endpoint)).status).toBe(401);
  expect(CalendarOAuthState.create).not.toHaveBeenCalled();
});

test.each(['Advisor', 'Coordinator', 'Administrator'])('refuses %s accounts', async (role) => {
  expect((await request(app).post(endpoint).set('Authorization', loginAs(role))).status).toBe(403);
  expect(CalendarOAuthState.create).not.toHaveBeenCalled();
});

test.each(['Normal Student', 'Advising Student'])('%s gets a browser-bound consent link for their own account', async (role) => {
  const before = Date.now();
  const response = await request(app).post(endpoint).set('Authorization', loginAs(role))
    .send({ student: 'someone-else' });
  expect(response.status).toBe(200);
  const url = new URL(response.body.authorizationUrl);
  const saved = CalendarOAuthState.create.mock.calls[0][0];
  const cookie = response.headers['set-cookie'][0];
  const browserSecret = cookie.split(';')[0].split('=')[1];

  expect(url.origin).toBe('https://accounts.google.com');
  expect(saved.student).toBe(STUDENT_ID);
  expect(saved.tokenVersion).toBe(0);
  expect(saved.stateHash).toBe(hash(url.searchParams.get('state')));
  expect(saved.browserHash).toBe(hash(browserSecret));
  expect(url.searchParams.get('code_challenge')).toBe(crypto.createHash('sha256').update(saved.codeVerifier).digest('base64url'));
  expect(url.searchParams.get('code_challenge_method')).toBe('S256');
  expect(saved.expiresAt.getTime()).toBeGreaterThanOrEqual(before + 600000);
  expect(saved.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 600000);
  expect(cookie).toContain('HttpOnly');
  expect(cookie).toContain('SameSite=Lax');
  expect(cookie).toContain('Path=/api/calendar');
  expect(cookie).toContain('Max-Age=600');
  expect(response.headers['cache-control']).toBe('no-store');
  expect(Object.keys(response.body)).toEqual(['authorizationUrl']);
  for (const secret of [saved.codeVerifier, browserSecret, process.env.GOOGLE_CALENDAR_CLIENT_SECRET]) {
    expect(JSON.stringify(response.body)).not.toContain(secret);
  }
});

test('generates independent random values on every connection attempt', async () => {
  const token = loginAs();
  const first = await request(app).post(endpoint).set('Authorization', token);
  const second = await request(app).post(endpoint).set('Authorization', token);
  expect(first.body.authorizationUrl).not.toBe(second.body.authorizationUrl);
  const [a, b] = CalendarOAuthState.create.mock.calls.map(([saved]) => saved);
  expect(a.codeVerifier).not.toBe(b.codeVerifier);
  expect(a.stateHash).not.toBe(b.stateHash);
  expect(a.browserHash).not.toBe(b.browserHash);
});

test.each([{ isActive: false }, { tokenVersion: 1 }])('rejects an inactive or revoked university session: %j', async (changes) => {
  const response = await request(app).post(endpoint).set('Authorization', loginAs('Normal Student', changes));
  expect(response.status).toBe(401);
  expect(CalendarOAuthState.create).not.toHaveBeenCalled();
});

test('rejects a forged login token', async () => {
  expect((await request(app).post(endpoint).set('Authorization', 'Bearer invalid')).status).toBe(401);
  expect(CalendarOAuthState.create).not.toHaveBeenCalled();
});

test('uses a Secure browser cookie for an HTTPS callback', async () => {
  process.env.GOOGLE_CALENDAR_REDIRECT_URI = 'https://university.example/api/calendar/google/callback';
  const response = await request(app).post(endpoint).set('Authorization', loginAs());
  expect(response.headers['set-cookie'][0]).toContain('; Secure');
});

test('missing Google configuration cannot create an authorization attempt', async () => {
  delete process.env.GOOGLE_CALENDAR_CLIENT_SECRET;
  const response = await request(app).post(endpoint).set('Authorization', loginAs());
  expect(response.status).toBe(503);
  expect(response.body.message).toContain('Google Calendar is not configured');
  expect(CalendarOAuthState.create).not.toHaveBeenCalled();
  expect(response.headers['set-cookie']).toBeUndefined();
});

test('a storage failure returns a safe error and no unusable cookie or consent link', async () => {
  CalendarOAuthState.create.mockRejectedValue(new Error('private database details'));
  const response = await request(app).post(endpoint).set('Authorization', loginAs());
  expect(response.status).toBe(500);
  expect(response.body).toEqual({ message: 'Could not start the Google Calendar connection. Please try again.' });
  expect(response.headers['set-cookie']).toBeUndefined();
});

test('missing encryption configuration prevents starting an unusable connection', async () => {
  delete process.env.GOOGLE_CALENDAR_TOKEN_ENCRYPTION_KEY;
  const response = await request(app).post(endpoint).set('Authorization', loginAs());
  expect(response.status).toBe(503);
  expect(response.body.message).toContain('GOOGLE_CALENDAR_TOKEN_ENCRYPTION_KEY');
  expect(CalendarOAuthState.create).not.toHaveBeenCalled();
  expect(response.headers['set-cookie']).toBeUndefined();
});
