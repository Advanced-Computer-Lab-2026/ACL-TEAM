import { test, expect } from '@playwright/test';
// Keep schedule/printing tests isolated from a developer's real calendar backend.
test.beforeEach(async ({ page }) => {
  await page.route('**/api/notifications/unread-count', (route) => route.fulfill({ json: { count: 0 } }));
  await page.route('**/api/advising-reminders', (route) => route.fulfill({ json: null }));
  await page.route('**/api/calendar/google/status', (route) => route.fulfill({ json: {
    configured: true, connected: false, requiresReconnect: false, scheduleReady: true,
  } }));
});
const ROLE_PATH = { 'Normal Student': 'normal-student', 'Advising Student': 'advising-student', Advisor: 'advisor', Coordinator: 'coordinator', Administrator: 'administrator' };
const session = (day = 'Monday', startTime = '08:15', endTime = '09:45', room = 'H3.1') => ({ day, startTime, endTime, room, groupNumber: 1 });
function payload({ status = null, courses, term } = {}) {
  return {
    student: { id: '64b0000000000000000000bb', fullName: 'Schedule QA Student', studentId: '64-20004', faculty: 'MET', major: 'DMET', status: status || 'active', scheduleStatus: status },
    term: term === undefined ? { id: 'term', name: 'Winter', academicYear: '2026/2027' } : term,
    courses: courses || [{ registrationId: 'reg1', code: 'CSEN 301', name: 'Software Engineering', schedule: {
      lecture: [session()], tutorial: [session('Tuesday', '11:45', '13:15', 'C2.4')], lab: [session('Thursday', '15:45', '17:15', 'Lab5.1')] } }],
  };
}
async function open(page, { role = 'Advising Student', data = payload(), error, statusCode = 200 } = {}) {
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
  await page.addInitScript(({ role }) => {
    localStorage.setItem('user', JSON.stringify({ role, fullName: 'Schedule QA Student' }));
    localStorage.setItem('token', 'qa-token');
    window.__printCalls = 0;
    window.print = () => { window.__printCalls += 1; };
  }, { role });
  await page.route('**/api/schedules/**', (route) => route.fulfill({ status: statusCode, contentType: 'application/json', body: JSON.stringify(error ? { message: error } : data) }));
  const self = ['Normal Student', 'Advising Student'].includes(role);
  await page.goto(`/${ROLE_PATH[role]}/${self ? 'schedule' : 'students/64b0000000000000000000bb/schedule'}`);
  await expect(page.locator('.schedule-overview, [role="alert"]')).toBeVisible();
}
const grid = (page) => page.locator('.schedule-grid');
const countPdfPages = (bytes) => (bytes.toString('latin1').match(/\/Type\s*\/Page\b/g) || []).length;

// The sidebar starts as the narrow icon rail and opens only on hover, keyboard focus or when pinned.
async function expectCollapsedSidebar(page) {
  const toggle = page.locator('.sidebar-toggle');
  await page.mouse.move(page.viewportSize().width - 20, 100);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await expect.poll(async () => (await page.locator('.sidebar').boundingBox()).width).toBeLessThan(80);
}

test('sidebar starts collapsed on load and refresh, opens on hover and closes when the pointer leaves', async ({ page }) => {
  await page.addInitScript(() => {
    window.__sidebarOpeningTransitions = 0;
    document.addEventListener('transitionrun', (event) => {
      if (event.target.matches('.sidebar') && event.propertyName === 'width') {
        window.__sidebarOpeningTransitions += 1;
      }
    });
  });
  await page.mouse.move(page.viewportSize().width - 20, 100);
  await open(page);
  const toggle = page.locator('.sidebar-toggle');
  await expectCollapsedSidebar(page);
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');

  await page.mouse.move(5, 100);
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect.poll(() => page.evaluate(() => window.__sidebarOpeningTransitions)).toBeGreaterThan(0);
  await expect.poll(async () => (await page.locator('.sidebar').boundingBox()).width).toBeGreaterThan(250);
  await page.mouse.move(page.viewportSize().width - 20, 100);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');

  await page.reload();
  await expectCollapsedSidebar(page);
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
});

// On a laptop screen the open sidebar pushes the content over (260ms); wait for it to settle before measuring.
const settle = (page) => page.locator('.content').evaluate((element) =>
  Promise.all(element.getAnimations().map((animation) => animation.finished)));

for (const role of ['Normal Student', 'Advising Student']) {
  test(`${role}: schedule follows the sidebar without going under it or scrolling sideways`, async ({ page }) => {
    await open(page, { role });
    await page.mouse.move(20, 100);
    const sidebar = page.locator('.sidebar');
    const toggle = page.locator('.sidebar-toggle');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect.poll(async () => (await sidebar.boundingBox()).width).toBeGreaterThan(250);
    await settle(page);
    const expandedGrid = await grid(page).boundingBox();
    expect(expandedGrid.width).toBeGreaterThan(page.viewportSize().width * 0.6);
    const contentLeft = await page.locator('.content').evaluate((element) =>
      element.getBoundingClientRect().x + parseFloat(getComputedStyle(element).paddingLeft));
    const scheduleLeft = (await page.locator('.schedule-page').boundingBox()).x;
    expect(contentLeft - scheduleLeft).toBeCloseTo(0, 1);
    const sidebarOpen = await sidebar.boundingBox();
    expect(expandedGrid.x).toBeGreaterThanOrEqual(sidebarOpen.x + sidebarOpen.width);

    await page.mouse.move(page.viewportSize().width - 20, 100);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect.poll(async () => (await sidebar.boundingBox()).width).toBeLessThan(80);
    await settle(page);
    const collapsedGrid = await grid(page).boundingBox();
    const rail = await sidebar.boundingBox();
    expect(collapsedGrid.x).toBeGreaterThanOrEqual(rail.x + rail.width);
    expect(collapsedGrid.width).toBeGreaterThan(expandedGrid.width);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize().width);

    await page.mouse.move(5, 100);
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await settle(page);
    await expect.poll(async () => (await grid(page).boundingBox()).width).toBeCloseTo(expandedGrid.width, 0);
    await expect(grid(page)).toContainText('Software Engineering');
  });
}

test('sidebar hamburger pins the menu open and restores hover mode on the next click', async ({ page }, testInfo) => {
  await open(page);
  await expectCollapsedSidebar(page);
  await settle(page);
  const toggle = page.locator('.sidebar-toggle');
  const sidebar = page.locator('.sidebar');
  const initialContent = await page.locator('.content').boundingBox();
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await page.getByRole('button', { name: 'Pin sidebar open' }).click();
  await page.mouse.move(900, 100);
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await expect.poll(async () => (await sidebar.boundingBox()).width).toBeGreaterThan(250);
  await settle(page);
  // Pinned, the menu keeps its own column and the content starts beside it.
  const pinnedSidebar = await sidebar.boundingBox();
  const pinnedContent = await page.locator('.content').boundingBox();
  expect(pinnedContent.x).toBeCloseTo(pinnedSidebar.x + pinnedSidebar.width, 0);
  expect(pinnedContent.x + pinnedContent.width).toBeCloseTo(initialContent.x + initialContent.width, 0);
  await page.screenshot({ path: testInfo.outputPath('sidebar-pinned.png'), animations: 'disabled' });

  await page.getByRole('button', { name: 'Unpin sidebar' }).click();
  await page.mouse.move(900, 100);
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
  await settle(page);
  const collapsedContent = await page.locator('.content').boundingBox();
  expect(collapsedContent.x).toBeCloseTo(initialContent.x, 0);
  expect(collapsedContent.width).toBeCloseTo(initialContent.width, 0);
  await page.screenshot({ path: testInfo.outputPath('sidebar-collapsed.png'), animations: 'disabled' });
  await page.mouse.move(5, 100);
  await expect(toggle).toHaveAttribute('aria-expanded', 'true');
  await page.mouse.move(900, 100);
  await expect(toggle).toHaveAttribute('aria-expanded', 'false');
});

test('menu search matches the start of item names and logout and can be cleared', async ({ page }) => {
  await open(page);
  await expectCollapsedSidebar(page);
  await page.getByRole('button', { name: 'Pin sidebar open' }).click();
  const search = page.getByRole('textbox', { name: 'Menu search' });
  await search.fill(' T ');
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Transcript', exact: true })).toBeVisible();
  await search.fill('courses');
  await expect(page.getByRole('status')).toHaveText('No menu items found.');
  await search.fill(' REGISTERED courses ');
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Registered courses' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Log out', exact: true })).toHaveCount(0);
  await search.fill('log out');
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Log out', exact: true })).toBeVisible();
  await search.fill('no such menu item');
  await expect(page.getByRole('status')).toHaveText('No menu items found.');
  await page.getByRole('button', { name: 'Clear menu search' }).click();
  await expect(search).toHaveValue('');
  await expect(page.getByRole('navigation', { name: 'Main' }).getByRole('link')).toHaveCount(12);
  await search.fill('profile');
  await search.press('Escape');
  await expect(search).toHaveValue('');
});

for (const role of Object.keys(ROLE_PATH)) {
  test(`${role}: collapsed menu retains icons and expanded labels do not overlap`, async ({ page }) => {
    await open(page, { role });
    await expectCollapsedSidebar(page);
    const sidebar = page.locator('.sidebar');
    await expect(page.locator('.sidebar-toggle')).toHaveAttribute('aria-expanded', 'false');
    const rail = await sidebar.boundingBox();
    const icons = page.locator('.nav-link .menu-icon');
    expect(await icons.count()).toBeGreaterThan(0);
    for (const icon of await icons.all()) {
      await expect(icon).toBeVisible();
      const box = await icon.boundingBox();
      expect(box.x).toBeGreaterThanOrEqual(rail.x);
      expect(box.x + box.width).toBeLessThanOrEqual(rail.x + rail.width);
    }
    await page.getByRole('button', { name: 'Pin sidebar open' }).click();
    await expect.poll(async () => (await sidebar.boundingBox()).width).toBeGreaterThan(270);
    const bounds = await sidebar.boundingBox();
    const brand = await page.locator('.sidebar-brand').boundingBox();
    const toggle = await page.locator('.sidebar-toggle').boundingBox();
    expect(brand.x).toBeGreaterThanOrEqual(toggle.x + toggle.width);
    expect(brand.x + brand.width).toBeLessThanOrEqual(bounds.x + bounds.width);
    for (const link of await page.locator('.nav-link').all()) {
      const icon = await link.locator('.sidebar-item-icon').boundingBox();
      const label = await link.locator('.nav-label').boundingBox();
      expect(label.x).toBeGreaterThanOrEqual(icon.x + icon.width);
      expect(label.x + label.width).toBeLessThanOrEqual(bounds.x + bounds.width);
    }
  });
}

for (const role of ['Normal Student', 'Advising Student']) {
  test(`${role}: all course/session details and direct printing`, async ({ page }) => {
    await open(page, { role });
    for (const text of ['CSEN 301', 'Software Engineering', 'Lecture', 'Tutorial', 'Lab', 'H3.1', 'C2.4', 'Lab5.1']) await expect(grid(page)).toContainText(text);
    await expect(grid(page).locator('.schedule-slot-heading')).toHaveCount(5);
    await expect(grid(page)).toContainText('11:45 AM - 1:15 PM');
    await expect(grid(page)).toContainText('3:45 PM - 5:15 PM');
    await expect(grid(page)).not.toContainText('hr 30');
    await page.getByRole('button', { name: 'Print schedule' }).click();
    expect(await page.evaluate(() => window.__printCalls)).toBe(1);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
}
for (const role of ['Advisor', 'Coordinator', 'Administrator']) {
  test(`${role}: student schedule has no self-service print button`, async ({ page }) => {
    let requested;
    page.on('request', (request) => { if (request.url().includes('/api/schedules/')) requested = request.url(); });
    await open(page, { role });
    expect(requested).toContain('/schedules/student/64b0000000000000000000bb');
    await expect(grid(page)).toContainText('Software Engineering');
    await expect(page.getByRole('button', { name: 'Print schedule' })).toHaveCount(0);
  });
}
test('Saturday–Friday order and spanning Free rectangles on all empty days', async ({ page }) => {
  await open(page);
  const days = grid(page).locator('.schedule-day-row');
  expect(await days.locator('.schedule-day-label').allTextContents()).toEqual(['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday']);
  for (const day of ['Saturday', 'Sunday', 'Wednesday', 'Friday']) {
    const row = days.filter({ has: page.locator('.schedule-day-label', { hasText: day }) });
    await expect(row.locator('.schedule-day-off')).toHaveText('Free');
    expect(await row.locator('.schedule-day-off').evaluate((el) => getComputedStyle(el).gridColumnStart)).toBe('span 5');
  }
});
for (const status of [null, 'Processed', ' processed ', 'PROCESSED']) {
  test(`assigned processed/legacy schedule printable: ${status}`, async ({ page }) => {
    await open(page, { data: payload({ status }) });
    await expect(page.getByRole('button', { name: 'Print schedule' })).toBeEnabled();
  });
}
for (const status of ['Draft', 'Pending', 'Rejected']) {
  test(`unprocessed ${status} schedule cannot print`, async ({ page }) => {
    await open(page, { data: payload({ status }) });
    await expect(page.getByRole('button', { name: 'Print schedule' })).toBeDisabled();
  });
}
for (const options of [{ courses: [] }, { courses: [], term: null }]) {
  test(`empty schedule disables printing: ${options.term === null ? 'no term' : 'no registrations'}`, async ({ page }) => {
    await open(page, { data: payload(options) });
    await expect(page.getByRole('button', { name: 'Print schedule' })).toBeDisabled();
    await expect(grid(page)).toHaveCount(0);
  });
}
test('courses without assigned sessions are not processed or printable', async ({ page }) => {
  await open(page, { data: payload({ courses: [{ registrationId: 'empty', code: 'CSEN 301', name: 'No assignments', schedule: { lecture: [], tutorial: [], lab: [] } }] }) });
  await expect(page.getByRole('button', { name: 'Print schedule' })).toBeDisabled();
  await expect(page.locator('.schedule-status')).not.toHaveText('Processed');
});
test('API 401 ends the session and opens the login page without a print control', async ({ page }) => {
  await page.addInitScript(() => {
    if (window.location.pathname.startsWith('/login')) return;
    localStorage.setItem('user', JSON.stringify({ role: 'Advising Student', fullName: 'Schedule QA Student' }));
    localStorage.setItem('token', 'qa-token');
  });
  await page.route('**/api/schedules/**', (route) => route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ message: 'Schedule error 401' }) }));
  await page.goto('/advising-student/schedule');
  await expect(page).toHaveURL(/\/login$/);
  expect(await page.evaluate(() => localStorage.getItem('token'))).toBeNull();
  await expect(page.getByRole('button', { name: 'Print schedule' })).toHaveCount(0);
});
for (const statusCode of [403, 404, 500]) {
  test(`API ${statusCode} error displayed without print control`, async ({ page }) => {
    await open(page, { statusCode, error: `Schedule error ${statusCode}` });
    await expect(page.getByRole('alert')).toHaveText(`Schedule error ${statusCode}`);
    await expect(page.getByRole('button', { name: 'Print schedule' })).toHaveCount(0);
  });
}
test('loading cannot print before the schedule has loaded', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ role: 'Normal Student' })));
  let complete;
  const ready = new Promise((resolve) => { complete = resolve; });
  await page.route('**/api/schedules/**', async (route) => { await ready; await route.fulfill({ json: payload() }); });
  await page.goto('/normal-student/schedule');
  await expect(page.getByText('Loading current schedule...')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Print schedule' })).toHaveCount(0);
  complete();
  await expect(page.getByRole('button', { name: 'Print schedule' })).toBeEnabled();
});
test('network failures show the fallback error without a print action', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ role: 'Normal Student' })));
  await page.route('**/api/schedules/**', (route) => route.abort());
  await page.goto('/normal-student/schedule');
  await expect(page.getByRole('alert')).toHaveText('Could not load the current schedule');
  await expect(page.getByRole('button', { name: 'Print schedule' })).toHaveCount(0);
});
test('a delayed previous student response cannot overwrite the newly selected student', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('user', JSON.stringify({ role: 'Coordinator' })));
  let release;
  const hold = new Promise((resolve) => { release = resolve; });
  const newData = payload();
  newData.student.fullName = 'New Student';
  await page.route('**/api/schedules/**', async (route) => {
    if (route.request().url().endsWith('/old')) { await hold; await route.fulfill({ json: payload() }); }
    else await route.fulfill({ json: newData });
  });
  await page.goto('/coordinator/students/old/schedule');
  await expect(page.getByText('Loading current schedule...')).toBeVisible();
  await page.evaluate(() => {
    history.pushState(null, '', '/coordinator/students/new/schedule');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page.locator('#schedule-title')).toHaveText('New Student');
  const oldResponse = page.waitForResponse((response) => response.url().endsWith('/schedules/student/old'));
  release();
  await oldResponse;
  await page.waitForLoadState('networkidle');
  await expect(page.locator('#schedule-title')).toHaveText('New Student');
});
test('missing optional student details do not prevent schedule display or printing', async ({ page }) => {
  const data = payload();
  data.student = {};
  await open(page, { data });
  await expect(page.locator('.schedule-overview')).toContainText('Not available');
  await expect(page.locator('.schedule-overview')).toContainText('Not specified');
  await expect(page.getByRole('button', { name: 'Print schedule' })).toBeEnabled();
});
for (const start of ['09:00', '13:30', '18:00']) {
  test(`off-standard ${start} session visible on screen and in print`, async ({ page }) => {
    await open(page, { data: payload({ courses: [{ registrationId: 'odd', code: 'ODD 101', name: 'Unusual time', schedule: { lecture: [session('Wednesday', start, '19:30')], tutorial: [], lab: [] } }] }) });
    await expect(grid(page)).toContainText('ODD 101');
    await page.emulateMedia({ media: 'print' });
    await expect(page.locator('.schedule-print-table')).toContainText('ODD 101');
  });
}
for (const viewport of [{ width: 375, height: 812 }, { width: 768, height: 1024 }, { width: 1366, height: 768 }, { width: 1440, height: 900 }, { width: 1920, height: 1080 }]) {
  test(`responsive layout without horizontal scroll: ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await open(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    if (viewport.width >= 1440) {
      const box = await grid(page).boundingBox();
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height);
    }
  });
}
for (const scenario of ['normal', 'advising', 'mobile', 'long names', 'dense']) {
  test(`one-page PDF with only the schedule: ${scenario}`, async ({ page }, testInfo) => {
    let data = payload();
    if (scenario === 'mobile') await page.setViewportSize({ width: 375, height: 812 });
    if (scenario === 'long names') {
      data.student.fullName = 'A student with a long full name to exercise summary wrapping';
      data.courses[0].name = 'Advanced Computer Science and Multimedia Systems Engineering with Research Applications';
    }
    if (scenario === 'dense') data.courses = Array.from({ length: 8 }, (_, i) => ({ ...data.courses[0], registrationId: `reg${i}`, code: `CSEN ${300 + i}` }));
    await open(page, { role: scenario === 'normal' ? 'Normal Student' : 'Advising Student', data });
    await page.emulateMedia({ media: 'print' });
    for (const selector of ['.sidebar', '.schedule-course-section', '.schedule-grid']) await expect(page.locator(selector)).toBeHidden();
    await expect(page.locator('.schedule-print-view')).toBeVisible();
    await expect(page.locator('.schedule-print-table tbody tr')).toHaveCount(7);
    await expect(page.locator('.schedule-print-free').last()).toHaveText('Free');
    // Exercise the same screen-to-print transition as the real button.
    await page.emulateMedia({ media: null });
    const pdf = await page.pdf({ path: testInfo.outputPath('schedule.pdf'), preferCSSPageSize: true, printBackground: true });
    expect(countPdfPages(pdf)).toBe(1);
    await page.emulateMedia({ media: 'print' });
    await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    const dimensions = await page.locator('.schedule-print-view').boundingBox();
    expect(dimensions.height).toBeLessThanOrEqual(194 * 96 / 25.4);
    expect(dimensions.width).toBeLessThanOrEqual(281 * 96 / 25.4 + 1);
    const expectedSessions = data.courses.reduce((total, course) => total + Object.values(course.schedule).flat().length, 0);
    await expect(page.locator('.schedule-print-course')).toHaveCount(expectedSessions);
    await page.locator('.schedule-print-view').screenshot({ path: testInfo.outputPath('print-layout.png') });
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    await page.emulateMedia({ media: 'screen' });
    await expect(grid(page)).toBeVisible();
  });
}
