// Req 116: read Google OAuth settings only when the calendar feature needs them.
// dotenv already loads server/.env in src/index.js before the app starts.
function getGoogleCalendarConfig() {
  const config = {
    clientId: (process.env.GOOGLE_CALENDAR_CLIENT_ID || '').trim(),
    clientSecret: (process.env.GOOGLE_CALENDAR_CLIENT_SECRET || '').trim(),
    redirectUri: (process.env.GOOGLE_CALENDAR_REDIRECT_URI
      || 'http://localhost:5000/api/calendar/google/callback').trim(),
    clientUrl: (process.env.CLIENT_URL || 'http://localhost:5173').trim(),
  };

  if (!config.clientId || !config.clientSecret) {
    const error = new Error('Google Calendar is not configured. Set GOOGLE_CALENDAR_CLIENT_ID and GOOGLE_CALENDAR_CLIENT_SECRET in server/.env.');
    error.status = 503;
    throw error;
  }

  try {
    for (const value of [config.redirectUri, config.clientUrl]) {
      const url = new URL(value);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Invalid URL');
    }
  } catch {
    const error = new Error('Google Calendar callback and frontend URLs must be valid HTTP or HTTPS URLs.');
    error.status = 503;
    throw error;
  }

  return config;
}

// A dedicated 256-bit key, kept outside the database and separate from JWT_SECRET.
function getCalendarEncryptionKey() {
  const value = (process.env.GOOGLE_CALENDAR_TOKEN_ENCRYPTION_KEY || '').trim();
  if (!/^[a-fA-F0-9]{64}$/.test(value)) {
    const error = new Error('Google Calendar token storage is not configured. Set GOOGLE_CALENDAR_TOKEN_ENCRYPTION_KEY to 64 hexadecimal characters in server/.env.');
    error.status = 503;
    throw error;
  }
  return Buffer.from(value, 'hex');
}

const UNIVERSITY_TIME_ZONE = 'Africa/Cairo';

module.exports = { getGoogleCalendarConfig, getCalendarEncryptionKey, UNIVERSITY_TIME_ZONE };
