const crypto = require('crypto');
const { getCalendarEncryptionKey } = require('../config/googleCalendar');

function tokenContext(studentId) {
  if (!studentId) throw new TypeError('A student is required for calendar token encryption.');
  // Bind the ciphertext to its owner and provider, so it cannot be moved to
  // another student's record and successfully decrypted there.
  return Buffer.from(`google-calendar:v1:${studentId}`);
}

function validTokens(tokens) {
  return tokens && ['accessToken', 'refreshToken'].every((name) =>
    typeof tokens[name] === 'string' && tokens[name].trim().length > 0);
}

function encryptCalendarTokens(studentId, tokens) {
  if (!validTokens(tokens)) throw new TypeError('Both Google Calendar tokens are required.');
  const key = getCalendarEncryptionKey();
  // A fresh nonce for EVERY encryption, even when the same tokens are saved again.
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(tokenContext(studentId));
  const plaintext = JSON.stringify({ accessToken: tokens.accessToken, refreshToken: tokens.refreshToken });
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  return ['v1', iv.toString('base64url'), cipher.getAuthTag().toString('base64url'),
    ciphertext.toString('base64url')].join('.');
}

// Used by the later sync step to recover credentials only inside the backend.
function decryptCalendarTokens(studentId, encryptedTokens) {
  const key = getCalendarEncryptionKey();
  try {
    const parts = typeof encryptedTokens === 'string' ? encryptedTokens.split('.') : [];
    if (parts.length !== 4 || parts[0] !== 'v1'
      || parts.slice(1).some((part) => !/^[A-Za-z0-9_-]+$/.test(part))) {
      throw new Error('Invalid encrypted payload');
    }
    const [iv, tag, ciphertext] = parts.slice(1).map((part) => Buffer.from(part, 'base64url'));
    if (iv.length !== 12 || tag.length !== 16) throw new Error('Invalid encryption parameters');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv, { authTagLength: 16 });
    decipher.setAAD(tokenContext(studentId));
    decipher.setAuthTag(tag);
    const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
    const tokens = JSON.parse(plaintext.toString('utf8'));
    if (!validTokens(tokens)) throw new Error('Invalid stored tokens');
    return tokens;
  } catch {
    throw new Error('Stored calendar credentials could not be decrypted. Please reconnect Google Calendar.');
  }
}

module.exports = { encryptCalendarTokens, decryptCalendarTokens };
