const { encryptCalendarTokens, decryptCalendarTokens } = require('../src/utils/calendarTokenEncryption');
const CalendarConnection = require('../src/models/CalendarConnection');

const studentId = '64b0000000000000000000aa';
const tokens = { accessToken: 'private-access-token', refreshToken: 'private-refresh-token' };

beforeEach(() => {
  process.env.GOOGLE_CALENDAR_TOKEN_ENCRYPTION_KEY = 'ab'.repeat(32);
});

test('recovers tokens without storing their plaintext', () => {
  const encrypted = encryptCalendarTokens(studentId, tokens);
  expect(encrypted).not.toContain(tokens.accessToken);
  expect(encrypted).not.toContain(tokens.refreshToken);
  expect(decryptCalendarTokens(studentId, encrypted)).toEqual(tokens);
});

test('encrypting identical tokens twice uses different nonces and ciphertext', () => {
  const first = encryptCalendarTokens(studentId, tokens);
  const second = encryptCalendarTokens(studentId, tokens);
  expect(first.split('.')[1]).not.toBe(second.split('.')[1]);
  expect(first.split('.')[3]).not.toBe(second.split('.')[3]);
  expect(decryptCalendarTokens(studentId, first)).toEqual(tokens);
  expect(decryptCalendarTokens(studentId, second)).toEqual(tokens);
});

test.each([1, 2, 3])('rejects modification of the nonce, tag, or ciphertext (part %i)', (index) => {
  const parts = encryptCalendarTokens(studentId, tokens).split('.');
  const value = Buffer.from(parts[index], 'base64url');
  value[0] ^= 1;
  parts[index] = value.toString('base64url');
  expect(() => decryptCalendarTokens(studentId, parts.join('.'))).toThrow('could not be decrypted');
});

test('rejects ciphertext copied to a different student', () => {
  const encrypted = encryptCalendarTokens(studentId, tokens);
  expect(() => decryptCalendarTokens('64b0000000000000000000bb', encrypted)).toThrow('could not be decrypted');
});

test('cannot decrypt credentials with a different encryption key', () => {
  const encrypted = encryptCalendarTokens(studentId, tokens);
  process.env.GOOGLE_CALENDAR_TOKEN_ENCRYPTION_KEY = 'cd'.repeat(32);
  expect(() => decryptCalendarTokens(studentId, encrypted)).toThrow('could not be decrypted');
});

test.each([null, '', 'plaintext', 'v2.aaaa.bbbb.cccc', 'v1.aaaa.bbbb.cccc', 'v1.%.tag.ciphertext'])('rejects malformed stored credentials (%#)', (value) => {
  expect(() => decryptCalendarTokens(studentId, value)).toThrow('could not be decrypted');
});

test.each(['', 'short', 'ab'.repeat(31), 'zz'.repeat(32)])('rejects missing or malformed configuration (%#)', (key) => {
  process.env.GOOGLE_CALENDAR_TOKEN_ENCRYPTION_KEY = key;
  try {
    encryptCalendarTokens(studentId, tokens);
    throw new Error('Expected missing configuration to fail');
  } catch (error) {
    expect(error.status).toBe(503);
    expect(error.message).toContain('GOOGLE_CALENDAR_TOKEN_ENCRYPTION_KEY');
  }
});

test.each([{ accessToken: 'token' }, { accessToken: 'token', refreshToken: ' ' }])('refuses incomplete credentials (%#)', (value) => {
  expect(() => encryptCalendarTokens(studentId, value)).toThrow('Both Google Calendar tokens are required');
});

test('connection documents omit credentials during JSON and object serialization', async () => {
  const encryptedTokens = encryptCalendarTokens(studentId, tokens);
  const document = new CalendarConnection({
    student: studentId, provider: 'google', encryptedTokens,
    accessTokenExpiresAt: new Date(Date.now() + 3600000),
    scopes: ['https://www.googleapis.com/auth/calendar.app.created'], connectedAt: new Date(),
  });
  await document.validate();
  // Backend code can explicitly read the field, but serialization strips it.
  expect(decryptCalendarTokens(studentId, document.encryptedTokens)).toEqual(tokens);
  expect(document.toJSON()).not.toHaveProperty('encryptedTokens');
  expect(document.toObject()).not.toHaveProperty('encryptedTokens');
  expect(JSON.stringify(document)).not.toContain(encryptedTokens);
});
