const CalendarConnection = require('../models/CalendarConnection');
const { getGoogleCalendarConfig } = require('../config/googleCalendar');
const { encryptCalendarTokens, decryptCalendarTokens } = require('../utils/calendarTokenEncryption');

const CALENDAR_SCOPE = 'https://www.googleapis.com/auth/calendar.app.created';
const failure = (message, status = 502, upstreamStatus) => Object.assign(new Error(message), { status, upstreamStatus });

async function googleFetch(url, options) {
  try {
    return await fetch(url, { ...options, signal: AbortSignal.timeout(15000), redirect: 'error' });
  } catch {
    throw failure('Google Calendar could not be reached. Please try again.');
  }
}

async function jsonBody(response) {
  try { return await response.json(); } catch { throw failure('Google Calendar returned an invalid response.'); }
}

async function getGoogleAccount(accessToken) {
  const response = await googleFetch('https://openidconnect.googleapis.com/v1/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) throw failure('Could not identify your Google account. Please authorize again.');
  const profile = await jsonBody(response);
  if (!profile || typeof profile.sub !== 'string' || !profile.sub
    || typeof profile.email !== 'string' || !profile.email || profile.email_verified !== true) {
    throw failure('Google did not provide a verified account email. Please authorize email access.', 403);
  }
  return { googleAccountId: profile.sub, email: profile.email };
}

async function reconnectRequired(connection) {
  await CalendarConnection.updateOne({ _id: connection._id }, { $set: { requiresReconnect: true } });
  throw failure('Google Calendar authorization has expired or was revoked. Please reconnect your account.', 409);
}

async function getAccessToken(connection, operation, forceRefresh = false) {
  if (connection.requiresReconnect) return reconnectRequired(connection);
  let tokens;
  try { tokens = decryptCalendarTokens(connection.student, connection.encryptedTokens); } catch (error) {
    if (error.status === 503) throw error;
    return reconnectRequired(connection);
  }
  if (!forceRefresh && new Date(connection.accessTokenExpiresAt).getTime() > Date.now() + 60000) {
    return tokens.accessToken;
  }
  await operation.renew();
  const { clientId, clientSecret } = getGoogleCalendarConfig();
  const response = await googleFetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret,
      grant_type: 'refresh_token', refresh_token: tokens.refreshToken }).toString(),
  });
  const result = await jsonBody(response);
  if (!response.ok) {
    if (result?.error === 'invalid_grant') return reconnectRequired(connection);
    throw failure('Could not refresh Google Calendar access. Please try again.');
  }
  if (!result || typeof result.access_token !== 'string' || !result.access_token
    || result.token_type !== 'Bearer' || !Number.isFinite(result.expires_in) || result.expires_in <= 0) {
    throw failure('Google returned invalid refreshed credentials. Please try again.');
  }
  if (typeof result.scope === 'string' && !result.scope.split(/\s+/).includes(CALENDAR_SCOPE)) {
    return reconnectRequired(connection);
  }
  const refreshed = {
    accessToken: result.access_token,
    refreshToken: typeof result.refresh_token === 'string' && result.refresh_token.trim()
      ? result.refresh_token : tokens.refreshToken,
  };
  const update = {
    encryptedTokens: encryptCalendarTokens(connection.student, refreshed),
    accessTokenExpiresAt: new Date(Date.now() + result.expires_in * 1000),
  };
  await operation.renew();
  await CalendarConnection.updateOne({ _id: connection._id }, { $set: update });
  Object.assign(connection, update);
  return refreshed.accessToken;
}

async function calendarRequest(connection, operation, path, { method = 'GET', body } = {}) {
  let accessToken = await getAccessToken(connection, operation);
  const send = async () => {
    await operation.renew();
    return googleFetch(`https://www.googleapis.com/calendar/v3${path}`, {
      method, headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  };
  let response = await send();
  if (response.status === 401) {
    accessToken = await getAccessToken(connection, operation, true);
    response = await send();
    if (response.status === 401) return reconnectRequired(connection);
  }
  if (!response.ok) throw failure('Google Calendar could not complete the request. Please try again.',
    response.status === 429 ? 503 : 502, response.status);
  return response.status === 204 ? null : jsonBody(response);
}

async function revokeGoogleConnection(connection, operation) {
  let tokens;
  try { tokens = decryptCalendarTokens(connection.student, connection.encryptedTokens); } catch (error) {
    if (error.status === 503) throw error;
    // Local deletion still lets the student remove unusable credentials.
    return false;
  }
  await operation.renew();
  const response = await googleFetch('https://oauth2.googleapis.com/revoke', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ token: tokens.refreshToken }).toString(),
  });
  if (!response.ok) {
    const result = await jsonBody(response);
    if (response.status !== 400 || result?.error !== 'invalid_token') {
      throw failure('Google access could not be revoked. Your connection was kept so you can try disconnecting again.');
    }
  }
  return true;
}

module.exports = { getGoogleAccount, getAccessToken, calendarRequest, revokeGoogleConnection };
