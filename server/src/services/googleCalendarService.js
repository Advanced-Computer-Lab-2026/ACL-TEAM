const { getGoogleCalendarConfig } = require('../config/googleCalendar');

// Identify the connected account and request access to calendars created by this app.
const GOOGLE_CALENDAR_SCOPES = Object.freeze([
  'openid',
  'email',
  'https://www.googleapis.com/auth/calendar.app.created',
]);

function createGoogleAuthorizationUrl({ state, codeChallenge } = {}) {
  // The connection endpoint will generate these from cryptographically random
  // values. This function checks their format before building the consent link.
  const validValue = (value) => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
  if (!validValue(state) || !validValue(codeChallenge)) {
    throw new TypeError('A valid OAuth state and PKCE code challenge are required.');
  }

  const { clientId, redirectUri } = getGoogleCalendarConfig();
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: GOOGLE_CALENDAR_SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent',
    state,
    code_challenge: codeChallenge,
    code_challenge_method: 'S256',
  }).toString();

  return url.toString();
}

async function exchangeGoogleAuthorizationCode({ code, codeVerifier }) {
  const { clientId, clientSecret, redirectUri } = getGoogleCalendarConfig();
  let tokens;
  try {
    const response = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
        code,
        code_verifier: codeVerifier,
      }).toString(),
      signal: AbortSignal.timeout(15000),
      redirect: 'error',
    });
    if (!response.ok) throw new Error('Token exchange rejected');
    tokens = await response.json();
    if (!tokens || typeof tokens.access_token !== 'string' || !tokens.access_token
      || tokens.token_type !== 'Bearer'
      || !Number.isFinite(tokens.expires_in) || tokens.expires_in <= 0) {
      throw new Error('Invalid token response');
    }
  } catch {
    // Never expose Google's raw response, authorization codes, or credentials.
    const error = new Error('Could not verify Google authorization. Please start the connection again.');
    error.status = 502;
    throw error;
  }

  const scopes = typeof tokens.scope === 'string' ? tokens.scope.split(/\s+/) : [];
  if (!scopes.includes('https://www.googleapis.com/auth/calendar.app.created')) {
    const error = new Error('Calendar permission was not granted. Please start again and allow calendar access.');
    error.status = 403;
    throw error;
  }

  // Only the backend receives these credentials; the callback encrypts them.
  return {
    accessToken: tokens.access_token,
    refreshToken: typeof tokens.refresh_token === 'string' ? tokens.refresh_token : null,
    expiresAt: new Date(Date.now() + tokens.expires_in * 1000),
    scopes,
  };
}

module.exports = { createGoogleAuthorizationUrl, exchangeGoogleAuthorizationCode, GOOGLE_CALENDAR_SCOPES };
