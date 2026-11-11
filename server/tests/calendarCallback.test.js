const crypto = require('crypto');
const request = require('supertest');
const User = require('../src/models/User');
const CalendarOAuthState = require('../src/models/CalendarOAuthState');
const CalendarConnection = require('../src/models/CalendarConnection');
const { decryptCalendarTokens } = require('../src/utils/calendarTokenEncryption');
const { withCalendarLock } = require('../src/services/calendarLockService');
const app = require('../src/app');

jest.mock('../src/models/User', () => ({ findById: jest.fn() }));
jest.mock('../src/models/CalendarOAuthState', () => ({ findOne: jest.fn(), findOneAndDelete: jest.fn() }));
jest.mock('../src/models/CalendarConnection', () => ({ findOneAndUpdate: jest.fn(), findOne: jest.fn() }));
jest.mock('../src/services/calendarLockService', () => ({
  withCalendarLock: jest.fn((_student, work) => work({ renew: async () => {} })),
}));

const endpoint = '/api/calendar/google/callback';
const state = 's'.repeat(43);
const browserSecret = 'b'.repeat(43);
const verifier = 'v'.repeat(43);
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');
const cookie = `guc_calendar_oauth=${browserSecret}`;
const calendarScope = 'https://www.googleapis.com/auth/calendar.app.created';
const originalFetch = global.fetch;
let attempt;
let student;

function callback(query = { state, code: 'google-authorization-code' }, browserCookie = cookie) {
  const req = request(app).get(endpoint).query(query);
  return browserCookie ? req.set('Cookie', browserCookie) : req;
}

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(process.env, {
    GOOGLE_CALENDAR_CLIENT_ID: 'test-client-id',
    GOOGLE_CALENDAR_CLIENT_SECRET: 'test-private-client-secret',
    GOOGLE_CALENDAR_TOKEN_ENCRYPTION_KEY: 'ab'.repeat(32),
    GOOGLE_CALENDAR_REDIRECT_URI: 'http://localhost:5000/api/calendar/google/callback',
    CLIENT_URL: 'http://localhost:5173',
  });
  attempt = {
    student: '64b0000000000000000000aa', tokenVersion: 2,
    stateHash: hash(state), browserHash: hash(browserSecret),
    codeVerifier: verifier, expiresAt: new Date(Date.now() + 600000),
  };
  student = { isActive: true, role: 'Normal Student', tokenVersion: 2 };
  CalendarConnection.findOneAndUpdate.mockResolvedValue({});
  CalendarConnection.findOne.mockReturnValue({ lean: jest.fn().mockResolvedValue(null) });
  User.findById.mockImplementation(() => ({ select: jest.fn().mockResolvedValue(student) }));
  CalendarOAuthState.findOne.mockImplementation((filter) => ({ select: async () => {
    const match = attempt && filter.stateHash === attempt.stateHash
      && filter.browserHash === attempt.browserHash && attempt.expiresAt > filter.expiresAt.$gt;
    return match ? { student: attempt.student } : null;
  } }));
  // Model the atomic lookup/removal so repeated or mismatched requests cannot
  // exchange tokens. Explicitly use the expiry condition provided by the handler.
  CalendarOAuthState.findOneAndDelete.mockImplementation((filter) => ({
    select: jest.fn().mockImplementation(async (selection) => {
      expect(selection).toBe('+codeVerifier');
      const match = attempt && filter.stateHash === attempt.stateHash
        && filter.browserHash === attempt.browserHash
        && attempt.expiresAt > filter.expiresAt.$gt;
      if (!match) return null;
      const result = attempt;
      attempt = null;
      return result;
    }),
  }));
  global.fetch = jest.fn().mockImplementation(async (url) => url.includes('/userinfo') ? {
    ok: true, json: async () => ({ sub: 'google-account-1', email: 'student@gmail.com', email_verified: true }),
  } : {
    ok: true,
    json: async () => ({
      access_token: 'private-access-token', refresh_token: 'private-refresh-token',
      token_type: 'Bearer', expires_in: 3600, scope: `openid email ${calendarScope}`,
    }),
  });
});

afterEach(() => { global.fetch = originalFetch; });

test.each(['Normal Student', 'Advising Student'])('verifies %s authorization without a Bearer header and keeps credentials private', async (role) => {
  student.role = role;
  const response = await callback();
  expect(response.status).toBe(200);
  expect(response.body).toEqual({
    authorizationVerified: true, connected: true,
    message: 'Google Calendar connected successfully.',
  });
  expect(User.findById).toHaveBeenCalledWith('64b0000000000000000000aa');
  const [filter, update, saveOptions] = CalendarConnection.findOneAndUpdate.mock.calls[0];
  expect(filter).toEqual({ student: '64b0000000000000000000aa', provider: 'google' });
  expect(saveOptions).toEqual({ upsert: true, runValidators: true });
  expect(decryptCalendarTokens(filter.student, update.$set.encryptedTokens)).toEqual({
    accessToken: 'private-access-token', refreshToken: 'private-refresh-token',
  });
  expect(JSON.stringify(update)).not.toContain('private-access-token');
  expect(JSON.stringify(update)).not.toContain('private-refresh-token');
  expect(update.$set.accessTokenExpiresAt.getTime()).toBeGreaterThan(Date.now() + 3500000);
  expect(update.$set.scopes).toContain(calendarScope);
  expect(update.$set.connectedAt).toBeInstanceOf(Date);
  expect(CalendarOAuthState.findOneAndDelete).toHaveBeenCalledWith({
    stateHash: hash(state), browserHash: hash(browserSecret),
    expiresAt: { $gt: expect.any(Date) },
  });
  expect(global.fetch).toHaveBeenCalledTimes(2);
  const [url, options] = global.fetch.mock.calls[0];
  expect(url).toBe('https://oauth2.googleapis.com/token');
  expect(options.method).toBe('POST');
  expect(options.headers['Content-Type']).toBe('application/x-www-form-urlencoded');
  expect(options.redirect).toBe('error');
  expect(options.signal).toBeDefined();
  expect(Object.fromEntries(new URLSearchParams(options.body))).toEqual({
    client_id: 'test-client-id', client_secret: 'test-private-client-secret',
    redirect_uri: process.env.GOOGLE_CALENDAR_REDIRECT_URI,
    grant_type: 'authorization_code', code: 'google-authorization-code', code_verifier: verifier,
  });
  expect(response.headers['cache-control']).toBe('no-store');
  expect(response.headers['referrer-policy']).toBe('no-referrer');
  expect(response.headers['set-cookie'][0]).toContain('guc_calendar_oauth=;');
  expect(response.headers['set-cookie'][0]).toContain('HttpOnly');
  for (const secret of ['private-access-token', 'private-refresh-token', verifier, 'test-private-client-secret']) {
    expect(response.text).not.toContain(secret);
  }
});

test.each([
  [{ code: 'code' }, cookie],
  [{ state: 'invalid', code: 'code' }, cookie],
  [{ state: [state, state], code: 'code' }, cookie],
  [{ state, code: 'code' }, null],
  [{ state, code: 'code' }, 'guc_calendar_oauth=%bad'],
  [{ state, code: 'code' }, `${cookie}; ${cookie}`],
])('rejects malformed state or cookies before database access: %j', async (query, browserCookie) => {
  expect((await callback(query, browserCookie)).status).toBe(400);
  expect(CalendarOAuthState.findOneAndDelete).not.toHaveBeenCalled();
  expect(global.fetch).not.toHaveBeenCalled();
});

test.each(['expired', 'wrong state', 'wrong browser', 'missing'])('rejects a %s attempt before contacting Google', async (scenario) => {
  if (scenario === 'expired') attempt.expiresAt = new Date(Date.now() - 1000);
  if (scenario === 'wrong state') attempt.stateHash = hash('another-state');
  if (scenario === 'wrong browser') attempt.browserHash = hash('another-browser');
  if (scenario === 'missing') attempt = null;
  const response = await callback();
  expect(response.status).toBe(400);
  expect(response.headers['set-cookie']).toBeUndefined();
  expect(global.fetch).not.toHaveBeenCalled();
  expect(User.findById).not.toHaveBeenCalled();
});

test('consumes each attempt only once', async () => {
  expect((await callback()).status).toBe(200);
  expect((await callback()).status).toBe(400);
  expect(global.fetch).toHaveBeenCalledTimes(2);
});

test.each([null, { isActive: false }, { role: 'Coordinator' }, { tokenVersion: 3 }])('rejects a deleted, inactive, nonstudent, or revoked account: %j', async (changes) => {
  student = changes === null ? null : { ...student, ...changes };
  expect((await callback()).status).toBe(401);
  expect(global.fetch).not.toHaveBeenCalled();
});

test('handles denied consent and consumes the attempt without exchanging a code', async () => {
  const response = await callback({ state, error: 'access_denied', error_description: 'untrusted-provider-text' });
  expect(response.status).toBe(400);
  expect(response.body.message).toContain('cancelled or denied');
  expect(response.text).not.toContain('untrusted-provider-text');
  expect(attempt).toBeNull();
  expect(global.fetch).not.toHaveBeenCalled();
});

test.each([undefined, '', '   ', ['a', 'b'], 'x'.repeat(4097)])('rejects missing or malformed authorization codes (%#)', async (code) => {
  expect((await callback({ state, code })).status).toBe(400);
  expect(global.fetch).not.toHaveBeenCalled();
});

test('reports provider failures without leaking the provider response', async () => {
  global.fetch.mockResolvedValue({ ok: false, json: async () => ({ error: 'private-provider-details' }) });
  const response = await callback();
  expect(response.status).toBe(502);
  expect(response.body.message).toContain('Could not verify Google authorization');
  expect(response.text).not.toContain('private-provider-details');
});

test('handles network failures and timeouts without exposing exception details', async () => {
  global.fetch.mockRejectedValue(new Error('private network details'));
  const response = await callback();
  expect(response.status).toBe(502);
  expect(response.text).not.toContain('private network details');
});

test.each([
  null, {},
  { access_token: 'token', token_type: 'Bearer', expires_in: 0 },
  { access_token: 'token', token_type: 'Bearer', expires_in: '3600' },
  { access_token: 'token', token_type: 'Other', expires_in: 3600 },
])('rejects invalid token responses (%#)', async (tokens) => {
  global.fetch.mockResolvedValue({ ok: true, json: async () => tokens });
  expect((await callback()).status).toBe(502);
});

test('requires actual calendar permission in the token response', async () => {
  global.fetch.mockResolvedValue({ ok: true, json: async () => ({
    access_token: 'token', token_type: 'Bearer', expires_in: 3600, scope: 'openid email',
  }) });
  const response = await callback();
  expect(response.status).toBe(403);
  expect(response.body.message).toContain('Calendar permission was not granted');
});

test('missing configuration returns 503 without consuming an attempt', async () => {
  delete process.env.GOOGLE_CALENDAR_CLIENT_SECRET;
  expect((await callback()).status).toBe(503);
  expect(CalendarOAuthState.findOneAndDelete).not.toHaveBeenCalled();
  expect(global.fetch).not.toHaveBeenCalled();
});

test('database errors return a safe message', async () => {
  CalendarOAuthState.findOneAndDelete.mockReturnValue({ select: jest.fn().mockRejectedValue(new Error('private database details')) });
  const response = await callback();
  expect(response.status).toBe(500);
  expect(response.text).not.toContain('private database details');
  expect(global.fetch).not.toHaveBeenCalled();
});

test.each([undefined, '', '   '])('refuses to overwrite a connection without a new refresh token (%#)', async (refreshToken) => {
  global.fetch.mockResolvedValue({ ok: true, json: async () => ({
    access_token: 'new-access-token', refresh_token: refreshToken,
    token_type: 'Bearer', expires_in: 3600, scope: calendarScope,
  }) });
  const response = await callback();
  expect(response.status).toBe(400);
  expect(response.body.message).toContain('Google did not provide offline access');
  expect(CalendarConnection.findOneAndUpdate).not.toHaveBeenCalled();
});

test('a connection save failure never reports success or reveals credentials', async () => {
  CalendarConnection.findOneAndUpdate.mockRejectedValue(new Error('private database details'));
  const response = await callback();
  expect(response.status).toBe(500);
  expect(response.body.connected).toBeUndefined();
  for (const secret of ['private database details', 'private-access-token', 'private-refresh-token']) {
    expect(response.text).not.toContain(secret);
  }
});

test.each(['', 'not-a-valid-key'])('an invalid storage key fails before consuming the callback (%#)', async (key) => {
  process.env.GOOGLE_CALENDAR_TOKEN_ENCRYPTION_KEY = key;
  const response = await callback();
  expect(response.status).toBe(503);
  expect(CalendarOAuthState.findOneAndDelete).not.toHaveBeenCalled();
  expect(global.fetch).not.toHaveBeenCalled();
  expect(CalendarConnection.findOneAndUpdate).not.toHaveBeenCalled();
});

test('reconnecting the same Google account retains its calendar and sync metadata', async () => {
  CalendarConnection.findOne.mockReturnValue({ lean: jest.fn().mockResolvedValue({
    googleAccountId: 'google-account-1', calendarId: 'existing-calendar',
  }) });
  expect((await callback()).status).toBe(200);
  const values = CalendarConnection.findOneAndUpdate.mock.calls[0][1].$set;
  expect(values).not.toHaveProperty('calendarId');
  expect(values).not.toHaveProperty('lastSyncedAt');
  expect(values.requiresReconnect).toBe(false);
  expect(values.email).toBe('student@gmail.com');
});

test('switching Google accounts clears the old account calendar reference', async () => {
  CalendarConnection.findOne.mockReturnValue({ lean: jest.fn().mockResolvedValue({ googleAccountId: 'another-account' }) });
  expect((await callback()).status).toBe(200);
  expect(CalendarConnection.findOneAndUpdate.mock.calls[0][1].$set).toMatchObject({
    googleAccountId: 'google-account-1', calendarId: null, lastSyncedAt: null, lastSyncedTerm: null, syncedEventCount: 0,
  });
});

test('unverified Google account identity cannot overwrite a connection', async () => {
  global.fetch.mockResolvedValueOnce({ ok: true, json: async () => ({
    access_token: 'token', refresh_token: 'refresh', token_type: 'Bearer', expires_in: 3600, scope: calendarScope,
  }) }).mockResolvedValueOnce({ ok: true, json: async () => ({ sub: 'id', email: 'email', email_verified: false }) });
  expect((await callback()).status).toBe(403);
  expect(CalendarConnection.findOneAndUpdate).not.toHaveBeenCalled();
});

test('browser callback redirects to the configured frontend without credentials', async () => {
  const response = await callback().set('Accept', 'text/html');
  expect(response.status).toBe(303);
  expect(response.headers.location).toBe('http://localhost:5173/normal-student/schedule?calendar=connected');
});

test('a disconnect winning the operation lease invalidates an already-started callback', async () => {
  withCalendarLock.mockImplementationOnce((_student, work) => {
    // Simulate disconnect deleting all pending attempts before callback gets its lease.
    attempt = null;
    return work({ renew: async () => {} });
  });
  const response = await callback();
  expect(response.status).toBe(400);
  expect(global.fetch).not.toHaveBeenCalled();
  expect(CalendarConnection.findOneAndUpdate).not.toHaveBeenCalled();
});
