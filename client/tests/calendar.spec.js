import { test, expect } from '@playwright/test';

const paths = { 'Normal Student': 'normal-student', 'Advising Student': 'advising-student',
  Advisor: 'advisor', Coordinator: 'coordinator', Administrator: 'administrator' };
const base = '/api/calendar/google';
const linked = { connected: true, email: 'student@gmail.com', calendarId: 'university-calendar',
  syncedEventCount: 3, lastSyncedAt: '2026-11-10T12:00:00.000Z' };

async function setup(page, options = {}) {
  const role = options.role || 'Normal Student';
  const state = {
    status: { configured: true, connected: false, requiresReconnect: false, scheduleReady: true,
      timeZone: 'Africa/Cairo', lastSyncedAt: null, syncedEventCount: 0, ...options.status },
    statusFailure: options.statusFailure, syncFailure: options.syncFailure,
    disconnectFailure: options.disconnectFailure, connectFailure: options.connectFailure,
    authorizationUrl: options.authorizationUrl || 'https://accounts.google.com/o/oauth2/v2/auth?client_id=test-client&state=test-state',
    requests: [], statusCalls: 0,
  };
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
  await page.addInitScript((role) => {
    localStorage.setItem('user', JSON.stringify({ id: 'test-user', role, fullName: 'QA Student' }));
    localStorage.setItem('token', 'calendar-test-token');
  }, role);
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path.startsWith(base)) {
      state.requests.push({ path, method: req.method(), headers: req.headers() });
      if (path.endsWith('/status')) {
        state.statusCalls += 1;
        if (options.holdStatus) await options.holdStatus;
        return state.statusFailure
          ? route.fulfill({ status: 502, json: { message: 'Could not check calendar status.' } })
          : route.fulfill({ json: state.status });
      }
      if (path.endsWith('/connect')) {
        if (options.holdConnect) await options.holdConnect;
        if (state.connectFailure) return route.fulfill({ status: 503, json: { message: 'GOOGLE_CALENDAR_CLIENT_SECRET missing' } });
        return route.fulfill({ headers: { 'Set-Cookie': 'guc_calendar_oauth=test-browser-cookie; Path=/api/calendar; HttpOnly; SameSite=Lax' },
          json: { authorizationUrl: state.authorizationUrl } });
      }
      if (path.endsWith('/sync')) {
        if (options.holdSync) await options.holdSync;
        if (state.syncFailure) {
          state.status.requiresReconnect = Boolean(options.revoked);
          return route.fulfill({ status: 409, json: { message: 'Please reconnect Google Calendar to continue.' } });
        }
        Object.assign(state.status, linked);
        return route.fulfill({ json: { eventCount: 3, created: 3, updated: 0, removed: 0,
          calendarId: linked.calendarId, lastSyncedAt: linked.lastSyncedAt, term: { id: 'term' } } });
      }
      if (path.endsWith('/connection')) {
        if (state.disconnectFailure) return route.fulfill({ status: 502, json: { message: 'Could not revoke Google access. Please try again.' } });
        Object.assign(state.status, { connected: false, requiresReconnect: false, email: null, calendarId: null,
          lastSyncedAt: null, syncedEventCount: 0 });
        return route.fulfill({ json: { connected: false, revoked: options.revokedOnDisconnect !== false,
          message: options.revokedOnDisconnect === false ? 'Local connection removed. Remove this app from your Google account connections to revoke access.'
            : 'Google Calendar disconnected. Existing calendar events were preserved.' } });
      }
    }
    if (path.startsWith('/api/schedules/')) return route.fulfill({ json: {
      student: { fullName: 'QA Student', studentId: '64-20004', major: 'CS', scheduleStatus: options.scheduleStatus || 'Processed' },
      term: options.noTerm ? null : { id: 'term', name: 'Winter', academicYear: '2026/2027' },
      courses: [{ code: 'CSEN 701', name: 'Embedded Systems', schedule: { lecture: [
        { day: 'Saturday', startTime: '08:15', endTime: '09:45', room: 'C7', groupNumber: 1 },
      ], tutorial: [], lab: [] } }],
    } });
    if (path.endsWith('/unread-count')) return route.fulfill({ json: { count: 0 } });
    if (path === '/api/advising-reminders') return route.fulfill({ json: null });
    return route.fulfill({ json: [] });
  });
  const self = ['Normal Student', 'Advising Student'].includes(role);
  await page.goto(`/${paths[role]}/${self ? 'schedule' : 'students/64b0000000000000000000aa/schedule'}${options.query || ''}`);
  await page.mouse.move(page.viewportSize().width - 5, 80);
  await expect(page.locator('.schedule-overview')).toBeVisible();
  return { state, errors };
}

const panel = (page) => page.getByRole('region', { name: /Your Google Calendar|Your Schedule, Connected/ });

for (const role of ['Normal Student', 'Advising Student']) {
  test(`${role}: reference-style panel uses the website palette and begins Google authorization`, async ({ page }, testInfo) => {
    const { state, errors } = await setup(page, { role });
    await expect(panel(page).getByRole('heading', { name: 'Link Your Google Calendar' })).toBeVisible();
    await expect(panel(page).getByText('Not connected', { exact: true })).toBeVisible();
    await expect(panel(page).getByRole('button', { name: 'Connect Google Calendar', exact: true })).toBeEnabled();
    // Poll: the button fades back from its waiting state (the pill loader) while the connection check finishes.
    await expect.poll(() => panel(page).getByRole('button', { name: 'Connect Google Calendar', exact: true })
      .evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgb(31, 95, 107)');
    await panel(page).screenshot({ path: testInfo.outputPath('calendar-disconnected.png'), animations: 'disabled' });
    await page.route('https://accounts.google.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<h1>Google consent test</h1>' }));
    await panel(page).getByRole('button', { name: 'Connect Google Calendar', exact: true }).click();
    await expect(page).toHaveURL(/https:\/\/accounts\.google\.com\/o\/oauth2\/v2\/auth/);
    const request = state.requests.find((request) => request.path.endsWith('/connect'));
    expect(request.method).toBe('POST');
    expect(request.headers.authorization).toBe('Bearer calendar-test-token');
    const cookies = await page.context().cookies('http://127.0.0.1:5174/api/calendar/google/callback');
    expect(cookies.find((cookie) => cookie.name === 'guc_calendar_oauth')).toMatchObject({ httpOnly: true, sameSite: 'Lax' });
    expect(errors).toEqual([]);
  });

  test(`${role}: connected student can sync and disconnect with confirmation`, async ({ page }, testInfo) => {
    const { state, errors } = await setup(page, { role, status: { ...linked, lastSyncedAt: null, syncedEventCount: 0 } });
    await expect(panel(page).getByText('student@gmail.com', { exact: true })).toBeVisible();
    await expect(panel(page)).toContainText('Not synced yet');
    await panel(page).getByRole('button', { name: 'Sync schedule', exact: true }).click();
    await expect(panel(page)).toContainText('3 weekly class events synced to Google Calendar.');
    await expect(panel(page)).toContainText('10 Nov 2026');
    await expect(panel(page)).toContainText('14:00');
    await expect(panel(page).getByRole('link', { name: /Open Google Calendar/ })).toHaveAttribute('href', 'https://calendar.google.com/');
    await panel(page).screenshot({ path: testInfo.outputPath('calendar-connected.png'), animations: 'disabled',
      style: '.toast-region, .app-header { visibility: hidden; }' });
    await panel(page).getByRole('button', { name: 'Disconnect', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Disconnect Google Calendar?' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(panel(page).getByRole('button', { name: 'Disconnect', exact: true })).toBeFocused();
    expect(state.requests.filter((request) => request.method === 'DELETE')).toHaveLength(0);
    await panel(page).getByRole('button', { name: 'Disconnect', exact: true }).click();
    await dialog.getByRole('button', { name: 'Disconnect', exact: true }).click();
    await expect(dialog).toHaveCount(0);
    await expect(panel(page).getByRole('button', { name: 'Connect Google Calendar', exact: true })).toBeEnabled();
    await expect(panel(page)).toContainText('Existing calendar events were preserved');
    expect(state.requests.filter((request) => request.method === 'DELETE')).toHaveLength(1);
    expect(errors).toEqual([]);
  });
}

test('callback success refreshes server status and removes only the callback query parameter', async ({ page }) => {
  await setup(page, { status: linked, query: '?calendar=connected&view=week#calendar' });
  await expect(panel(page)).toContainText('Google Calendar connected. You can now sync your schedule.');
  await expect(page).toHaveURL(/\/normal-student\/schedule\?view=week#calendar$/);
  await expect(panel(page).getByText('Connected', { exact: true })).toBeVisible();
});

test('callback errors preserve an existing connection and show a retry message', async ({ page }) => {
  await setup(page, { status: linked, query: '?calendar=error' });
  await expect(panel(page)).toContainText('Google authorization was not completed');
  await expect(panel(page).getByText('student@gmail.com')).toBeVisible();
  await expect(page).toHaveURL(/\/normal-student\/schedule$/);
});

test('a callback query cannot report a connection that the server does not confirm', async ({ page }) => {
  await setup(page, { query: '?calendar=connected' });
  await expect(panel(page)).toContainText('Google authorization was not completed');
  await expect(panel(page).getByRole('button', { name: 'Connect Google Calendar', exact: true })).toBeEnabled();
});

test('revoked access shows reconnect controls and never offers syncing', async ({ page }) => {
  await setup(page, { status: { ...linked, requiresReconnect: true } });
  await expect(panel(page).getByRole('button', { name: 'Reconnect Google Calendar', exact: true })).toBeEnabled();
  await expect(panel(page).getByText('Reconnect needed', { exact: true })).toBeVisible();
  await expect(panel(page).getByRole('button', { name: 'Sync schedule', exact: true })).toHaveCount(0);
});

test('a failed sync updates revoked status and offers reconnection', async ({ page }) => {
  await setup(page, { status: linked, syncFailure: true, revoked: true });
  await panel(page).getByRole('button', { name: 'Sync schedule', exact: true }).click();
  await expect(panel(page)).toContainText('Please reconnect Google Calendar to continue.');
  await expect(panel(page).getByRole('button', { name: 'Reconnect Google Calendar', exact: true })).toBeEnabled();
});

test('unprocessed schedules can connect but cannot sync', async ({ page }) => {
  await setup(page, { status: { ...linked, scheduleReady: false }, scheduleStatus: 'Open draft' });
  await expect(panel(page).getByRole('button', { name: 'Sync schedule', exact: true })).toBeDisabled();
  await expect(panel(page)).toContainText('Your schedule needs to be processed');
});

test('advising readiness uses the backend draft status rather than a stale user status', async ({ page }) => {
  await setup(page, { role: 'Advising Student', status: linked, scheduleStatus: 'Open draft' });
  await expect(panel(page).getByRole('button', { name: 'Sync schedule', exact: true })).toBeEnabled();
});

test('no active term disables syncing with an explanation', async ({ page }) => {
  await setup(page, { status: linked, noTerm: true });
  await expect(panel(page).getByRole('button', { name: 'Sync schedule', exact: true })).toBeDisabled();
  await expect(panel(page)).toContainText('when an academic term is active');
});

test('unavailable configuration shows student-friendly copy and disables connecting', async ({ page }) => {
  await setup(page, { status: { configured: false } });
  await expect(panel(page)).toContainText('Please contact your university administrator');
  await expect(panel(page).getByRole('button', { name: 'Connect Google Calendar', exact: true })).toBeDisabled();
  await expect(panel(page)).not.toContainText('.env');
});

test('status request failure can be retried without hiding the timetable', async ({ page }) => {
  const { state } = await setup(page, { statusFailure: true });
  await expect(panel(page)).toContainText('Could not check calendar status.');
  await expect(page.locator('.schedule-grid')).toContainText('Embedded Systems');
  state.statusFailure = false;
  await panel(page).getByRole('button', { name: 'Try checking again' }).click();
  await expect(panel(page).getByRole('button', { name: 'Connect Google Calendar', exact: true })).toBeEnabled();
});

test('connect failure hides server configuration details and permits retry', async ({ page }) => {
  await setup(page, { connectFailure: true });
  await panel(page).getByRole('button', { name: 'Connect Google Calendar', exact: true }).click();
  await expect(panel(page)).toContainText('Google Calendar is temporarily unavailable');
  await expect(panel(page)).not.toContainText('GOOGLE_CALENDAR_CLIENT_SECRET');
  await expect(panel(page).getByRole('button', { name: 'Connect Google Calendar', exact: true })).toBeEnabled();
});

test('connect rejects a non-Google authorization URL', async ({ page }) => {
  await setup(page, { authorizationUrl: 'https://unrelated.example/authorize' });
  await panel(page).getByRole('button', { name: 'Connect Google Calendar', exact: true }).click();
  await expect(panel(page)).toContainText('invalid authorization link');
  await expect(page).toHaveURL(/\/normal-student\/schedule$/);
});

test('disconnect failures keep the linked account and allow a retry', async ({ page }) => {
  const { state } = await setup(page, { status: linked, disconnectFailure: true });
  await panel(page).getByRole('button', { name: 'Disconnect', exact: true }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Disconnect', exact: true }).click();
  await expect(panel(page)).toContainText('Could not revoke Google access');
  await expect(dialog).toBeVisible();
  await expect(panel(page).getByText('student@gmail.com', { exact: true })).toBeVisible();
  state.disconnectFailure = false;
  await dialog.getByRole('button', { name: 'Disconnect', exact: true }).click();
  await expect(dialog).toHaveCount(0);
});

test('unconfirmed revocation displays the Google-account follow-up message', async ({ page }) => {
  await setup(page, { status: linked, revokedOnDisconnect: false });
  await panel(page).getByRole('button', { name: 'Disconnect', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Disconnect', exact: true }).click();
  await expect(panel(page)).toContainText('Remove this app from your Google account connections');
  await expect(panel(page).getByRole('button', { name: 'Connect Google Calendar', exact: true })).toBeEnabled();
});

test('pending sync disables repeated mutations', async ({ page }) => {
  let release;
  const holdSync = new Promise((resolve) => { release = resolve; });
  const { state } = await setup(page, { status: linked, holdSync });
  await panel(page).getByRole('button', { name: 'Sync schedule', exact: true }).click();
  await expect(panel(page).getByRole('button', { name: 'Syncing schedule…', exact: true })).toBeDisabled();
  await expect(panel(page).getByRole('button', { name: 'Disconnect', exact: true })).toBeDisabled();
  expect(state.requests.filter((request) => request.path.endsWith('/sync'))).toHaveLength(1);
  release();
  await expect(panel(page).getByRole('button', { name: 'Sync schedule', exact: true })).toBeEnabled();
});

test('connection loading is visible and cannot trigger authorization prematurely', async ({ page }) => {
  let release;
  const holdStatus = new Promise((resolve) => { release = resolve; });
  await setup(page, { holdStatus });
  await expect(panel(page).getByRole('button', { name: 'Checking connection…', exact: true })).toBeDisabled();
  release();
  await expect(panel(page).getByRole('button', { name: 'Connect Google Calendar', exact: true })).toBeEnabled();
});

for (const role of ['Advisor', 'Coordinator', 'Administrator']) {
  test(`${role}: viewing a student schedule never exposes calendar controls`, async ({ page }) => {
    const { state } = await setup(page, { role });
    await expect(page.locator('.schedule-grid')).toContainText('Embedded Systems');
    await expect(page.locator('.google-calendar-panel')).toHaveCount(0);
    expect(state.requests).toHaveLength(0);
  });
}

test('mobile layout stacks the illustration and keeps actions inside the viewport', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await setup(page);
  const button = panel(page).getByRole('button', { name: 'Connect Google Calendar', exact: true });
  await expect(button).toBeEnabled();
  await panel(page).screenshot({ path: testInfo.outputPath('calendar-mobile.png'), animations: 'disabled' });
  const artwork = await page.locator('.calendar-art').boundingBox();
  const content = await page.locator('.google-calendar-content').boundingBox();
  expect(content.y).toBeGreaterThan(artwork.y + artwork.height);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  const bounds = await button.boundingBox();
  expect(bounds.width).toBeGreaterThan(200);
  expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
});

test('calendar panel stays out of the printed schedule', async ({ page }) => {
  await setup(page, { status: linked });
  await expect(panel(page).getByRole('button', { name: 'Sync schedule', exact: true })).toBeEnabled();
  await panel(page).getByRole('button', { name: 'Sync schedule', exact: true }).click();
  await expect(panel(page)).toContainText('3 weekly class events synced');
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('.google-calendar-panel')).toBeHidden();
  await expect(page.locator('.toast-region')).toBeHidden();
  await expect(page.locator('.schedule-print-table')).toContainText('Embedded Systems');
});
