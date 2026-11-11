const crypto = require('crypto');
const CalendarOAuthState = require('../models/CalendarOAuthState');
const CalendarConnection = require('../models/CalendarConnection');
const User = require('../models/User');
const ROLES = require('../constants/roles');
const { getGoogleCalendarConfig, getCalendarEncryptionKey, UNIVERSITY_TIME_ZONE } = require('../config/googleCalendar');
const { encryptCalendarTokens } = require('../utils/calendarTokenEncryption');
const { createGoogleAuthorizationUrl, exchangeGoogleAuthorizationCode } = require('../services/googleCalendarService');
const { getGoogleAccount, revokeGoogleConnection } = require('../services/googleCalendarApi');
const { hasProcessedSchedule, loadProcessedSchedule, syncSchedule } = require('../services/calendarScheduleService');
const { withCalendarLock } = require('../services/calendarLockService');

const OAUTH_ATTEMPT_TTL_MS = 10 * 60 * 1000;
const hash = (value) => crypto.createHash('sha256').update(value).digest('hex');

// POST /api/calendar/google/connect
exports.startGoogleConnection = async (req, res) => {
  try {
    const { redirectUri } = getGoogleCalendarConfig();
    getCalendarEncryptionKey(); // Fail before consent if we cannot store tokens.
    const state = crypto.randomBytes(32).toString('base64url');
    const browserSecret = crypto.randomBytes(32).toString('base64url');
    const codeVerifier = crypto.randomBytes(32).toString('base64url');
    const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');

    const authorizationUrl = createGoogleAuthorizationUrl({ state, codeChallenge });
    await CalendarOAuthState.create({
      student: req.user._id, // Always use the logged-in student, never a body parameter.
      tokenVersion: req.user.tokenVersion || 0,
      stateHash: hash(state),
      browserHash: hash(browserSecret),
      codeVerifier,
      expiresAt: new Date(Date.now() + OAUTH_ATTEMPT_TTL_MS),
    });

    // The browser sends this cookie when Google redirects back to our callback.
    // Together with state, it will bind the callback to the browser that started it.
    res.cookie('guc_calendar_oauth', browserSecret, {
      httpOnly: true,
      sameSite: 'lax',
      secure: redirectUri.startsWith('https://'),
      path: '/api/calendar',
      maxAge: OAUTH_ATTEMPT_TTL_MS,
    });
    res.set('Cache-Control', 'no-store');
    return res.json({ authorizationUrl });
  } catch (error) {
    if (error.status === 503) return res.status(503).json({ message: error.message });
    return res.status(500).json({ message: 'Could not start the Google Calendar connection. Please try again.' });
  }
};

// GET /api/calendar/google/callback
// Google redirects the browser here; the university Bearer token is not present.
exports.handleGoogleCallback = async (req, res) => {
  res.set({ 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' });
  let studentRole;
  try {
    const { redirectUri } = getGoogleCalendarConfig();
    getCalendarEncryptionKey();
    const { state, code, error: googleError } = req.query;
    const cookies = (req.headers.cookie || '').split(';').map((part) => part.trim());
    const browserCookies = cookies.filter((part) => part.startsWith('guc_calendar_oauth='));
    const browserSecret = browserCookies.length === 1
      ? browserCookies[0].slice('guc_calendar_oauth='.length) : null;
    const validRandomValue = (value) => typeof value === 'string' && /^[A-Za-z0-9_-]{43}$/.test(value);
    if (!validRandomValue(state) || !validRandomValue(browserSecret)) {
      return res.status(400).json({ message: 'Invalid Google Calendar connection attempt. Please start again.' });
    }

    const attemptFilter = () => ({
      stateHash: hash(state),
      browserHash: hash(browserSecret),
      expiresAt: { $gt: new Date() },
    });
    // Read only the owner first. Consume the attempt AFTER acquiring the same
    // lease as disconnect, so disconnect can invalidate a callback in progress.
    const pending = await CalendarOAuthState.findOne(attemptFilter()).select('student');
    if (!pending) {
      return res.status(400).json({ message: 'This connection attempt is invalid, expired, or already used. Please start again.' });
    }
    const result = await withCalendarLock(pending.student, async (operation) => {
      // This second lookup rechecks expiry and atomically enforces single use.
      const attempt = await CalendarOAuthState.findOneAndDelete(attemptFilter()).select('+codeVerifier');
      if (!attempt) {
        throw Object.assign(new Error('This connection attempt is invalid, expired, or already used. Please start again.'), { status: 400 });
      }
      res.clearCookie('guc_calendar_oauth', {
        httpOnly: true, sameSite: 'lax', secure: redirectUri.startsWith('https://'), path: '/api/calendar',
      });
      // Recheck the university session while holding the operation lease.
      const student = await User.findById(attempt.student).select('+tokenVersion');
      if (!student || !student.isActive
        || ![ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT].includes(student.role)
        || (student.tokenVersion || 0) !== attempt.tokenVersion) {
        throw Object.assign(new Error('Your university session changed. Please sign in and start again.'), { status: 401 });
      }
      studentRole = student.role;
      if (googleError !== undefined) {
        throw Object.assign(new Error('Google authorization was cancelled or denied. Please start again.'), { status: 400 });
      }
      if (typeof code !== 'string' || !code.trim() || code.length > 4096) {
        throw Object.assign(new Error('Google did not return a valid authorization code. Please start again.'), { status: 400 });
      }
      const tokens = await exchangeGoogleAuthorizationCode({ code, codeVerifier: attempt.codeVerifier });
      if (!tokens.refreshToken || !tokens.refreshToken.trim()) {
        // Keep any existing connection intact. Do not mix an old refresh token
        // with this new grant, which could belong to a different Google account.
        throw Object.assign(new Error('Google did not provide offline access. Please authorize again. If this continues, remove this app from your Google account connections and reconnect.'), { status: 400 });
      }
      await operation.renew();
      const profile = await getGoogleAccount(tokens.accessToken);
      const existing = await CalendarConnection.findOne({ student: attempt.student, provider: 'google' }).lean();
      const resetCalendar = !existing || existing.googleAccountId !== profile.googleAccountId;
      const encryptedTokens = encryptCalendarTokens(attempt.student, tokens);
      await operation.renew();
      await CalendarConnection.findOneAndUpdate(
        { student: attempt.student, provider: 'google' },
        { $set: {
          encryptedTokens,
          accessTokenExpiresAt: tokens.expiresAt,
          scopes: tokens.scopes,
          connectedAt: new Date(),
          ...profile,
          requiresReconnect: false,
          ...(resetCalendar ? { calendarId: null, lastSyncedAt: null, lastSyncedTerm: null, syncedEventCount: 0 } : {}),
        } },
        { upsert: true, runValidators: true },
      );
      return { authorizationVerified: true, connected: true, message: 'Google Calendar connected successfully.' };
    });
    return callbackResult(req, res, 200, result, studentRole);
  } catch (error) {
    const status = [400, 401, 403, 409, 502, 503].includes(error.status) ? error.status : 500;
    return callbackResult(req, res, status, { message: status === 500
      ? 'Could not complete Google authorization. Please start again.' : error.message }, studentRole);
  }
};

function callbackResult(req, res, status, body, role) {
  // Browser navigations return to the correct schedule page. API clients can
  // request JSON; neither response carries codes, tokens, or provider errors.
  if (role && (req.get('Accept') || '').includes('text/html')) {
    const { clientUrl } = getGoogleCalendarConfig();
    const prefix = role === ROLES.NORMAL_STUDENT ? 'normal-student' : 'advising-student';
    const url = new URL(`/${prefix}/schedule`, clientUrl);
    url.searchParams.set('calendar', status === 200 ? 'connected' : 'error');
    return res.redirect(303, url.toString());
  }
  return res.status(status).json(body);
}

function calendarError(res, error) {
  const status = [400, 403, 409, 502, 503].includes(error.status) ? error.status : 500;
  return res.status(status).json({ message: status === 500
    ? 'Could not complete the Google Calendar operation. Please try again.' : error.message });
}

exports.googleConnectionStatus = async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    let configured = true;
    try { getGoogleCalendarConfig(); getCalendarEncryptionKey(); } catch { configured = false; }
    const connection = await CalendarConnection.findOne({ student: req.user._id, provider: 'google' }).lean();
    const scheduleReady = await hasProcessedSchedule(req.user);
    // Explicitly whitelist metadata, even if a future query accidentally selects credentials.
    return res.json({ provider: 'google', configured, scheduleReady, connected: Boolean(connection),
      requiresReconnect: Boolean(connection?.requiresReconnect), email: connection?.email || null,
      timeZone: UNIVERSITY_TIME_ZONE, calendarId: connection?.calendarId || null,
      connectedAt: connection?.connectedAt || null, lastSyncedAt: connection?.lastSyncedAt || null,
      lastSyncedTerm: connection?.lastSyncedTerm || null, syncedEventCount: connection?.syncedEventCount || 0 });
  } catch (error) { return calendarError(res, error); }
};

exports.disconnectGoogle = async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const result = await withCalendarLock(req.user._id, async (operation) => {
      const connection = await CalendarConnection.findOne({ student: req.user._id, provider: 'google' })
        .select('+encryptedTokens').lean();
      const revoked = connection ? await revokeGoogleConnection(connection, operation) : true;
      await operation.renew();
      if (connection) await CalendarConnection.deleteOne({ _id: connection._id });
      // A previously opened consent screen must not reconnect after disconnect.
      await CalendarOAuthState.deleteMany({ student: req.user._id });
      return { connected: false, revoked, eventsPreserved: true,
        message: revoked ? 'Google Calendar disconnected. Existing calendar events were preserved.'
          : 'Local connection removed. Remove this app from your Google account connections to revoke access.' };
    });
    return res.json(result);
  } catch (error) { return calendarError(res, error); }
};

exports.syncGoogleSchedule = async (req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const result = await withCalendarLock(req.user._id, async (operation) => {
      // Validate all schedule data before any Google API mutation.
      const schedule = await loadProcessedSchedule(req.user);
      const connection = await CalendarConnection.findOne({ student: req.user._id, provider: 'google' })
        .select('+encryptedTokens').lean();
      if (!connection) throw Object.assign(new Error('Connect Google Calendar before synchronizing your schedule.'), { status: 409 });
      return syncSchedule(connection, operation, schedule);
    });
    return res.json(result);
  } catch (error) { return calendarError(res, error); }
};
