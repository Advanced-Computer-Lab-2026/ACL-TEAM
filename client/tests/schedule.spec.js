import { test, expect } from '@playwright/test';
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
for (const statusCode of [401, 403, 404, 500]) {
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
for (const viewport of [{ width: 375, height: 812 }, { width: 768, height: 1024 }, { width: 1366, height: 768 }, { width: 1920, height: 1080 }]) {
  test(`responsive layout without horizontal scroll: ${viewport.width}px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await open(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    if (viewport.width >= 1366) {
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
