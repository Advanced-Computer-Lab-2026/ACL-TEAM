const CalendarConnection = require('../src/models/CalendarConnection');
const { encryptCalendarTokens, decryptCalendarTokens } = require('../src/utils/calendarTokenEncryption');
const { calendarRequest, getAccessToken, revokeGoogleConnection } = require('../src/services/googleCalendarApi');
jest.mock('../src/models/CalendarConnection', () => ({ updateOne: jest.fn() }));

const originalFetch = global.fetch;
const response = (status, body) => ({ status, ok: status >= 200 && status < 300, json: async () => body });
let connection;
let operation;
beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(process.env, { GOOGLE_CALENDAR_CLIENT_ID: 'client', GOOGLE_CALENDAR_CLIENT_SECRET: 'secret',
    GOOGLE_CALENDAR_TOKEN_ENCRYPTION_KEY: 'ab'.repeat(32) });
  connection = { _id: 'connection1', student: 'student1',
    encryptedTokens: encryptCalendarTokens('student1', { accessToken: 'access', refreshToken: 'refresh' }),
    accessTokenExpiresAt: new Date(Date.now() + 3600000) };
  operation = { renew: jest.fn().mockResolvedValue() };
  CalendarConnection.updateOne.mockResolvedValue({ matchedCount: 1 });
  global.fetch = jest.fn();
});
afterEach(() => { global.fetch = originalFetch; });

test('uses a valid access token without refreshing', async () => {
  expect(await getAccessToken(connection, operation)).toBe('access');
  expect(global.fetch).not.toHaveBeenCalled();
});

test('refreshes expiring access and retains the refresh token when Google omits it', async () => {
  connection.accessTokenExpiresAt = new Date(Date.now() + 30000);
  global.fetch.mockResolvedValue(response(200, { access_token: 'new-access', token_type: 'Bearer', expires_in: 3600 }));
  expect(await getAccessToken(connection, operation)).toBe('new-access');
  expect(new URLSearchParams(global.fetch.mock.calls[0][1].body).get('refresh_token')).toBe('refresh');
  expect(decryptCalendarTokens('student1', connection.encryptedTokens)).toEqual({ accessToken: 'new-access', refreshToken: 'refresh' });
  expect(JSON.stringify(CalendarConnection.updateOne.mock.calls)).not.toContain('new-access');
});

test('stores a rotated refresh token when Google supplies one', async () => {
  global.fetch.mockResolvedValue(response(200, { access_token: 'new', refresh_token: 'rotated', token_type: 'Bearer', expires_in: 3600 }));
  await getAccessToken(connection, operation, true);
  expect(decryptCalendarTokens('student1', connection.encryptedTokens).refreshToken).toBe('rotated');
});

test('retries an API 401 once with refreshed credentials', async () => {
  global.fetch.mockResolvedValueOnce(response(401, {}))
    .mockResolvedValueOnce(response(200, { access_token: 'new', token_type: 'Bearer', expires_in: 3600 }))
    .mockResolvedValueOnce(response(200, { id: 'calendar1' }));
  expect(await calendarRequest(connection, operation, '/calendars/calendar1')).toEqual({ id: 'calendar1' });
  expect(global.fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer access');
  expect(global.fetch.mock.calls[2][1].headers.Authorization).toBe('Bearer new');
  expect(global.fetch).toHaveBeenCalledTimes(3);
});

test('a second API 401 marks the connection for reconnection and stops retrying', async () => {
  global.fetch.mockResolvedValueOnce(response(401, {}))
    .mockResolvedValueOnce(response(200, { access_token: 'new', token_type: 'Bearer', expires_in: 3600 }))
    .mockResolvedValueOnce(response(401, {}));
  await expect(calendarRequest(connection, operation, '/calendars/calendar1')).rejects.toMatchObject({ status: 409 });
  expect(CalendarConnection.updateOne).toHaveBeenLastCalledWith({ _id: 'connection1' }, { $set: { requiresReconnect: true } });
  expect(global.fetch).toHaveBeenCalledTimes(3);
});

test('invalid_grant marks a revoked grant for reconnection', async () => {
  global.fetch.mockResolvedValue(response(400, { error: 'invalid_grant', error_description: 'private details' }));
  await expect(getAccessToken(connection, operation, true)).rejects.toMatchObject({ status: 409 });
});

test('missing calendar scope on refresh requires reconnection', async () => {
  global.fetch.mockResolvedValue(response(200, { access_token: 'new', token_type: 'Bearer', expires_in: 3600, scope: 'openid email' }));
  await expect(getAccessToken(connection, operation, true)).rejects.toMatchObject({ status: 409 });
});

test('tampered credentials are not used in a network request', async () => {
  connection.encryptedTokens = 'bad';
  await expect(getAccessToken(connection, operation)).rejects.toMatchObject({ status: 409 });
  expect(global.fetch).not.toHaveBeenCalled();
});

test('transient refresh failure leaves saved credentials intact', async () => {
  global.fetch.mockResolvedValue(response(503, { error: 'temporarily_unavailable' }));
  await expect(getAccessToken(connection, operation, true)).rejects.toMatchObject({ status: 502 });
  expect(CalendarConnection.updateOne).not.toHaveBeenCalled();
});

test('request failures never expose provider details', async () => {
  global.fetch.mockResolvedValue(response(403, { private: 'provider secrets' }));
  await expect(calendarRequest(connection, operation, '/calendars/x')).rejects.toMatchObject({
    status: 502, upstreamStatus: 403, message: 'Google Calendar could not complete the request. Please try again.',
  });
});

test('handles an empty successful delete response', async () => {
  global.fetch.mockResolvedValue(response(204));
  expect(await calendarRequest(connection, operation, '/calendars/x/events/y', { method: 'DELETE' })).toBeNull();
});

test('revokes using the refresh token in the POST body', async () => {
  global.fetch.mockResolvedValue(response(200));
  expect(await revokeGoogleConnection(connection, operation)).toBe(true);
  const [url, options] = global.fetch.mock.calls[0];
  expect(url).toBe('https://oauth2.googleapis.com/revoke');
  expect(options.method).toBe('POST');
  expect(new URLSearchParams(options.body).get('token')).toBe('refresh');
});

test('already-invalid tokens can still be disconnected', async () => {
  global.fetch.mockResolvedValue(response(400, { error: 'invalid_token' }));
  expect(await revokeGoogleConnection(connection, operation)).toBe(true);
});

test('revocation service failures leave credentials available for retry', async () => {
  global.fetch.mockResolvedValue(response(500, { error: 'private' }));
  await expect(revokeGoogleConnection(connection, operation)).rejects.toMatchObject({ status: 502 });
});

test('unreadable local credentials can be removed without claiming revocation', async () => {
  connection.encryptedTokens = 'corrupt';
  expect(await revokeGoogleConnection(connection, operation)).toBe(false);
  expect(global.fetch).not.toHaveBeenCalled();
});

test('lost operation leases prevent Google mutations', async () => {
  operation.renew.mockRejectedValue(Object.assign(new Error('Lease lost'), { status: 409 }));
  await expect(calendarRequest(connection, operation, '/calendars', { method: 'POST', body: {} })).rejects.toMatchObject({ status: 409 });
  expect(global.fetch).not.toHaveBeenCalled();
});
