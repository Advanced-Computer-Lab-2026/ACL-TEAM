import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
const { parseCsv } = createRequire(import.meta.url)('../../server/src/utils/courseCsv.js');
const api = 'http://127.0.0.1:5004';
// Search sits behind a magnifying glass: open it if it is closed, then return the input.
const searchBox = async (page, name) => {
  const toggle = page.getByRole('button', { name, exact: true });
  if (await toggle.count()) await toggle.click();
  return page.getByRole('searchbox', { name, exact: true });
};
// Filters live in a dialog opened from the round sliders button: open it, run the steps inside, close it.
async function inFilters(page, steps) {
  const dialog = page.getByRole('dialog', { name: 'Filters' });
  await page.getByRole('button', { name: /^Filters/ }).click();
  await steps(dialog);
  await dialog.getByRole('button', { name: 'Close filters' }).click();
}
let fixture;
const table = (page) => page.getByRole('table', { name: 'Schedule processing history' });
async function login(page, role = 'coordinator') {
  await page.goto('/login');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByLabel('GUC email').fill(`${role === 'administrator' ? 'admin' : role}@guc.edu.eg`);
  await page.getByLabel('Password', { exact: true }).fill('HistoryTest123!');
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/${role}$`));
}
async function process(request, student, action = 'processed', reason = '') {
  const session = await request.post(`${api}/api/auth/login`, { data: { email: 'advisor@guc.edu.eg', password: 'HistoryTest123!' } });
  const { token } = await session.json();
  const response = await request.post(`${api}/api/students/${student}/schedule-lifecycle`, {
    headers: { Authorization: `Bearer ${token}` }, data: { action, reason },
  });
  expect(response.ok()).toBeTruthy();
}
async function lifecycleClick(page, name) {
  const [response] = await Promise.all([
    page.waitForResponse((response) => response.url().includes('/schedule-lifecycle') && response.request().method() === 'POST'),
    page.getByRole('button', { name, exact: true }).click(),
  ]);
  expect(response.ok()).toBeTruthy();
}
async function downloadCsv(page, testInfo, filename = 'history.csv') {
  const [download] = await Promise.all([
    page.waitForEvent('download'), page.getByRole('button', { name: 'Export CSV', exact: true }).click(),
  ]);
  const target = testInfo.outputPath(filename);
  await download.saveAs(target);
  const parsed = parseCsv(await readFile(target, 'utf8'));
  expect(parsed.unterminatedQuote).toBe(false);
  return { rows: parsed.rows, filename: download.suggestedFilename() };
}
test.beforeEach(async ({ request }) => {
  const reset = await request.post(`${api}/__e2e/reset`);
  expect(reset.ok()).toBeTruthy(); fixture = await reset.json();
});

test('Advisor processing/reopening is automatically visible to Coordinator with all required details', async ({ page }) => {
  await login(page, 'advisor');
  await page.goto(`/advisor/students/${fixture.student}`);
  await expect(page.getByRole('heading', { name: 'Farah History', exact: true })).toBeVisible();
  await expect(page.getByLabel('Reopening reason', { exact: true })).toBeHidden();
  for (const name of ['Approve extra hours (+2h)', 'Approve graduation plan', 'Record exit exam decision']) {
    await expect(page.getByRole('button', { name, exact: true })).toBeVisible();
  }
  await lifecycleClick(page, 'Mark schedule processed');
  await expect(page.getByText('Schedule processed and student notified.', { exact: true }).last()).toBeVisible();
  await page.getByRole('button', { name: 'Reopen schedule', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Reopen schedule', exact: true })).toBeVisible();
  await expect(page.getByLabel('Reopening reason', { exact: true })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Confirm reopening', exact: true })).toBeDisabled();
  await page.getByLabel('Reopening reason', { exact: true }).fill('Change tutorial group because of a timetable clash.');
  await page.screenshot({ path: 'test-results/schedule-history/reopen-dialog-desktop.png' });
  await lifecycleClick(page, 'Confirm reopening');
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByText('Schedule reopened and student notified.', { exact: true })).toBeVisible();
  await lifecycleClick(page, 'Mark schedule processed');
  await expect(page.getByText('Schedule processed and student notified.', { exact: true }).last()).toBeVisible();
  await login(page);
  await page.goto(`/coordinator/students/${fixture.student}`);
  await expect(page.getByRole('heading', { name: 'Farah History', exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Schedule history', exact: true }).last().click();
  await expect(page).toHaveURL(new RegExp(`/students/${fixture.student}/schedule-history$`));
  await expect(table(page).locator('tbody tr')).toHaveCount(3);
  await expect(table(page).locator('tbody tr').first()).toContainText('Version 2');
  const reopened = table(page).getByRole('row').filter({ hasText: 'Reopened' });
  await expect(reopened).toContainText('Version 1');
  await expect(reopened).toContainText('Change tutorial group because of a timetable clash.');
  for (const value of ['70-12001', 'Dr. Omar Hassan', 'advisor@guc.edu.eg', 'Advisor']) await expect(reopened).toContainText(value);
  await expect(reopened.locator('time')).toHaveAttribute('datetime', /^\d{4}-\d{2}-\d{2}T/);
  await page.reload();
  await expect(table(page).locator('tbody tr')).toHaveCount(3);
  await page.getByRole('link', { name: 'All schedule history' }).click();
  await expect(table(page).locator('tbody tr')).toHaveCount(3);
  await page.screenshot({ path: 'test-results/schedule-history/history-desktop.png', fullPage: true });
});

test('reopening dialog fits a phone, keeps focus inside, and Cancel or Escape never submits', async ({ page, request }) => {
  await process(request, fixture.student);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await login(page, 'advisor');
  await page.goto(`/advisor/students/${fixture.student}/draft-schedule`);
  const reopen = page.getByRole('button', { name: 'Reopen schedule', exact: true });
  const dialog = page.getByRole('dialog', { name: 'Reopen schedule', exact: true });
  let writes = 0;
  page.on('request', request => { if (request.url().includes('/schedule-lifecycle') && request.method() === 'POST') writes++; });
  await reopen.click();
  const reason = dialog.getByLabel('Reopening reason', { exact: true });
  await expect(reason).toBeFocused();
  await reason.fill('   ');
  await expect(dialog.getByRole('button', { name: 'Confirm reopening', exact: true })).toBeDisabled();
  await reason.fill('Change the lab group after a room change.');
  await reason.focus(); await page.keyboard.press('Shift+Tab');
  await expect(dialog.getByRole('button', { name: 'Confirm reopening', exact: true })).toBeFocused();
  const bounds = await dialog.boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0); expect(bounds.x + bounds.width).toBeLessThanOrEqual(375);
  expect(bounds.y).toBeGreaterThanOrEqual(0); expect(bounds.y + bounds.height).toBeLessThanOrEqual(812);
  await page.screenshot({ path: 'test-results/schedule-history/reopen-dialog-mobile.png' });
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden(); await expect(reopen).toBeFocused();
  await reopen.click(); await expect(reason).toHaveValue('');
  await reason.fill('This message should be discarded.');
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(dialog).toBeHidden(); await expect(reopen).toBeFocused();
  expect(writes).toBe(0);
});

test('failed reopening keeps the message for retry and blocks duplicate submissions while saving', async ({ page, request }) => {
  await process(request, fixture.student);
  await login(page, 'advisor'); await page.goto(`/advisor/students/${fixture.student}/draft-schedule`);
  const dialog = page.getByRole('dialog', { name: 'Reopen schedule', exact: true });
  await page.getByRole('button', { name: 'Reopen schedule', exact: true }).click();
  const reason = dialog.getByLabel('Reopening reason', { exact: true });
  const message = 'A room change requires a revised tutorial group.';
  await reason.fill(message);
  let release;
  const saving = new Promise(resolve => { release = resolve; });
  let attempts = 0;
  const intercept = async route => {
    attempts++; await saving;
    await route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ message: 'Could not reopen the schedule. Please retry.' }) });
  };
  const routePattern = '**/api/students/*/schedule-lifecycle';
  await page.route(routePattern, intercept);
  await dialog.getByRole('button', { name: 'Confirm reopening', exact: true }).click();
  await expect(dialog.getByRole('button', { name: 'Reopening…', exact: true })).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Cancel', exact: true })).toBeDisabled();
  await page.keyboard.press('Escape'); await expect(dialog).toBeVisible();
  release();
  await expect(dialog.getByRole('alert')).toContainText('Could not reopen the schedule. Please retry.');
  await expect(reason).toHaveValue(message); expect(attempts).toBe(1);
  await page.unroute(routePattern, intercept);
  await lifecycleClick(page, 'Confirm reopening');
  await expect(dialog).toBeHidden();
  await lifecycleClick(page, 'Mark schedule processed');
  await login(page); await page.goto(`/coordinator/students/${fixture.student}/schedule-history`);
  await expect(table(page).locator('tbody tr')).toHaveCount(3);
  await expect(table(page).locator('tbody tr').first()).toContainText('Version 2');
  await expect(table(page).getByRole('row').filter({ hasText: 'Reopened' })).toContainText(message);
});

test('both viewer roles can navigate between global history, a selected student and student details', async ({ page, request }) => {
  await process(request, fixture.student); await process(request, fixture.otherStudent);
  for (const role of ['coordinator', 'administrator']) {
    await login(page, role);
    await page.getByRole('navigation', { name: 'Main', exact: true }).getByRole('link', { name: 'Schedule history', exact: true }).click();
    await expect(table(page).locator('tbody tr')).toHaveCount(2);
    await table(page).getByRole('link', { name: 'Farah History', exact: true }).click();
    await expect(table(page).locator('tbody tr')).toHaveCount(1);
    await expect(table(page)).not.toContainText('Hana History');
    await page.getByRole('link', { name: 'Back to student', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Farah History', exact: true })).toBeVisible();
    await page.getByRole('link', { name: 'Schedule history', exact: true }).last().click();
    await expect(table(page).locator('tbody tr')).toHaveCount(1);
    await expect(page.locator('main').getByRole('button', { name: /edit|delete|add entry/i })).toHaveCount(0);
  }
});

test('filters persist on reload and give useful empty, invalid-date and failure states', async ({ page, request }) => {
  await process(request, fixture.student); await process(request, fixture.student, 'reopened', 'Fix lab');
  await process(request, fixture.otherStudent);
  await login(page); await page.goto('/coordinator/schedule-history');
  await inFilters(page, (f) => f.getByLabel('Action', { exact: true }).selectOption('reopened'));
  await expect(table(page).locator('tbody tr')).toHaveCount(1);
  await (await searchBox(page, 'Search history')).fill('70-12001');
  await expect(page).toHaveURL(/search=70-12001/);
  await page.reload();
  await expect(table(page).locator('tbody tr')).toHaveCount(1);
  await expect(page.getByLabel('Action', { exact: true })).toHaveValue('reopened');
  await inFilters(page, (f) => f.getByLabel('To date (UTC)').fill('2000-01-01'));
  await expect(page.getByRole('heading', { name: 'No activity matches these filters' })).toBeVisible();
  await inFilters(page, (f) => f.getByRole('button', { name: 'Clear filters', exact: true }).click());
  await expect(table(page).locator('tbody tr')).toHaveCount(3);
  await inFilters(page, async (f) => {
    await f.getByLabel('From date (UTC)').fill('2030-01-01');
    await f.getByLabel('To date (UTC)').fill('2020-01-01');
    await expect(f.getByRole('alert')).toContainText('Enter a valid date range');
    await f.getByRole('button', { name: 'Clear filters', exact: true }).click();
  });
  await expect(table(page).locator('tbody tr')).toHaveCount(3);
  await page.route('**/api/schedule-history*', (route) => route.fulfill({ status: 500, json: { message: 'History temporarily unavailable' } }));
  await page.getByRole('button', { name: 'Refresh history' }).click();
  await expect(page.getByRole('alert')).toContainText('History temporarily unavailable');
  await page.unroute('**/api/schedule-history*');
  await page.getByRole('button', { name: 'Refresh history' }).click();
  await expect(table(page).locator('tbody tr')).toHaveCount(3);
});

test('mobile history supports keyboard filters and long reasons without horizontal overflow', async ({ page, request }) => {
  const reason = `Update tutorial selection. ${'Long explanatory text for the revision. '.repeat(15)}`;
  await process(request, fixture.student, 'reopened', reason);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await login(page); await page.goto('/coordinator/schedule-history');
  await expect(table(page).locator('tbody tr')).toHaveCount(1);
  await expect(table(page)).toContainText(reason.trim());
  // Filters open in a dialog; open it from the keyboard.
  await page.getByRole('button', { name: /^Filters/ }).focus(); await page.keyboard.press('Enter');
  await page.getByRole('dialog', { name: 'Filters' }).getByLabel('Action', { exact: true }).focus();
  await page.keyboard.press('r'); await page.keyboard.press('Enter');
  await expect(page.getByLabel('Action', { exact: true })).toBeFocused();
  await expect(page.getByRole('button', { name: 'Refresh history' })).toBeEnabled();
  await expect(table(page).locator('tbody tr')).toHaveCount(1);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.screenshot({ path: 'test-results/schedule-history/history-mobile.png', fullPage: true });
  await page.setViewportSize({ width: 812, height: 375 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
});

test('pagination shows every action once and Req 126 exports matching records from all pages', async ({ page, request }, testInfo) => {
  for (let index = 0; index < 21; index += 1) await process(request, fixture.student);
  await login(page); await page.goto('/coordinator/schedule-history');
  await expect(table(page).locator('tbody tr')).toHaveCount(20);
  await expect(table(page).locator('tbody tr').first()).toContainText('Version 21');
  await page.getByRole('button', { name: 'Next page', exact: true }).click();
  await expect(table(page).locator('tbody tr')).toHaveCount(1);
  await expect(table(page)).toContainText('Version 1');
  await page.reload();
  await expect(table(page).locator('tbody tr')).toHaveCount(1);
  await expect(page.getByRole('button', { name: 'Next page', exact: true })).toBeDisabled();
  const exported = await downloadCsv(page, testInfo);
  expect(exported.rows).toHaveLength(22);
  expect(exported.rows[1][3]).toBe('21');
  expect(exported.rows[21][3]).toBe('1');
  await page.getByRole('button', { name: 'Previous page', exact: true }).click();
  await expect(table(page).locator('tbody tr')).toHaveCount(20);
});

test('empty student history is clear and Advisors cannot access history data', async ({ page }) => {
  await login(page);
  await page.goto(`/coordinator/students/${fixture.student}/schedule-history`);
  await expect(page.getByRole('heading', { name: 'No schedule activity yet' })).toBeVisible();
  await login(page, 'advisor');
  await expect(page.getByRole('navigation', { name: 'Main', exact: true }).getByRole('link', { name: 'Schedule history', exact: true })).toHaveCount(0);
  const status = await page.evaluate(async () => {
    const result = await fetch('/api/schedule-history', { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });
    return result.status;
  });
  expect(status).toBe(403);
});

test('Req 124: both roles combine action and date filters with accessible inline validation', async ({ page, request }) => {
  await process(request, fixture.student);
  await process(request, fixture.student, 'reopened', 'Fix tutorial');
  const today = new Date().toISOString().slice(0, 10);
  for (const role of ['coordinator', 'administrator']) {
    await login(page, role); await page.goto(`/${role}/students/${fixture.student}/schedule-history`);
    await inFilters(page, async (f) => {
      await f.getByLabel('From date (UTC)').fill(today);
      await f.getByLabel('To date (UTC)').fill(today);
    });
    await expect(table(page).locator('tbody tr')).toHaveCount(2);
    await inFilters(page, (f) => f.getByLabel('Action', { exact: true }).selectOption('processed'));
    await expect(table(page).locator('tbody tr')).toHaveCount(1);
    await expect(table(page).locator('tbody')).toContainText('Processed');
    await inFilters(page, (f) => f.getByLabel('From date (UTC)').fill('2099-01-01'));
    await expect(page.locator('#history-range-error')).toContainText('Enter a valid date range');
    await expect(page.getByLabel('From date (UTC)')).toHaveAttribute('aria-invalid', 'true');
    await expect(table(page)).toHaveCount(0);
    await inFilters(page, (f) => f.getByRole('button', { name: 'Clear filters', exact: true }).click());
    await expect(table(page).locator('tbody tr')).toHaveCount(2);
  }
});

test('Req 125: both roles search by student ID, staff name and GUC email and retain action filters', async ({ page, request }) => {
  await process(request, fixture.student); await process(request, fixture.student, 'reopened', 'Fix tutorial');
  await process(request, fixture.otherStudent);
  for (const role of ['coordinator', 'administrator']) {
    await login(page, role); await page.goto(`/${role}/schedule-history`);
    await expect(table(page).locator('tbody tr')).toHaveCount(3);
    for (const [search, count] of [['70-12001', 2], ['OMAR HASS', 3], ['ADVISOR@GUC.EDU.EG', 3]]) {
      await (await searchBox(page, 'Search history')).fill(search);
      await expect(page.getByRole('button', { name: 'Refresh history' })).toBeEnabled();
      await expect(table(page).locator('tbody tr')).toHaveCount(count);
    }
    await inFilters(page, (f) => f.getByLabel('Action', { exact: true }).selectOption('reopened'));
    await expect(table(page).locator('tbody tr')).toHaveCount(1);
    await page.reload();
    await expect((await searchBox(page, 'Search history'))).toHaveValue('ADVISOR@GUC.EDU.EG');
    await expect(table(page).locator('tbody tr')).toHaveCount(1);
    await (await searchBox(page, 'Search history')).fill('no-such-staff@guc.edu.eg');
    await expect(page.getByRole('heading', { name: 'No activity matches these filters' })).toBeVisible();
    await inFilters(page, (f) => f.getByRole('button', { name: 'Clear filters', exact: true }).click());
    await expect(table(page).locator('tbody tr')).toHaveCount(3);
  }
});

test('Req 126: both roles download filtered global and student-specific CSV files with all displayed details', async ({ page, request }, testInfo) => {
  const reason = 'Change "lab", please\nسبب إعادة الفتح';
  await process(request, fixture.student); await process(request, fixture.student, 'reopened', reason);
  await process(request, fixture.otherStudent);
  const today = new Date().toISOString().slice(0, 10);
  for (const role of ['coordinator', 'administrator']) {
    await login(page, role); await page.goto(`/${role}/schedule-history`);
    await (await searchBox(page, 'Search history')).fill('70-12001');
    await inFilters(page, async (f) => {
      await f.getByLabel('Action', { exact: true }).selectOption('reopened');
      await f.getByLabel('From date (UTC)').fill(today); await f.getByLabel('To date (UTC)').fill(today);
    });
    await expect(table(page).locator('tbody tr')).toHaveCount(1);
    const global = await downloadCsv(page, testInfo, `${role}-global.csv`);
    expect(global.filename).toMatch(/^schedule-history-all-students-\d{4}-\d{2}-\d{2}\.csv$/);
    expect(global.rows).toHaveLength(2);
    expect(global.rows[1]).toEqual(['70-12001', 'Farah History', 'Reopened', '1', 'Dr. Omar Hassan',
      'advisor@guc.edu.eg', 'Advisor', expect.stringMatching(/^\d{4}-.*Z$/), reason, 'Recorded at action time']);
    await table(page).getByRole('link', { name: 'Farah History', exact: true }).click();
    await expect(table(page).locator('tbody tr')).toHaveCount(2);
    const scoped = await downloadCsv(page, testInfo, `${role}-student.csv`);
    expect(scoped.filename).toContain('schedule-history-70-12001-');
    expect(scoped.rows).toHaveLength(3);
    expect(scoped.rows.slice(1).every((row) => row[0] === '70-12001')).toBe(true);
  }
});

test('Req 126: export reports progress, handles failure, permits retry and disables empty exports', async ({ page, request }, testInfo) => {
  await process(request, fixture.student);
  await login(page); await page.goto('/coordinator/schedule-history');
  await expect(table(page).locator('tbody tr')).toHaveCount(1);
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/schedule-history/export**', async (route) => {
    await gate; await route.fulfill({ status: 503, json: { message: 'Export temporarily unavailable' } });
  });
  await page.getByRole('button', { name: 'Export CSV', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Preparing export…', exact: true })).toBeDisabled();
  release();
  await expect(page.getByRole('alert')).toContainText('Export temporarily unavailable');
  await page.unroute('**/api/schedule-history/export**');
  expect((await downloadCsv(page, testInfo)).rows).toHaveLength(2);
  await (await searchBox(page, 'Search history')).fill('no-match');
  await expect(page.getByRole('heading', { name: 'No activity matches these filters' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Export CSV', exact: true })).toBeDisabled();
});

test('Req 126: CSV export is keyboard accessible on mobile without overflow', async ({ page, request }, testInfo) => {
  await process(request, fixture.student);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await login(page); await page.goto('/coordinator/schedule-history');
  const button = page.getByRole('button', { name: 'Export CSV', exact: true });
  await expect(button).toBeEnabled();
  await button.focus();
  const [download] = await Promise.all([page.waitForEvent('download'), page.keyboard.press('Enter')]);
  await download.saveAs(testInfo.outputPath('mobile-history.csv'));
  await expect(button).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/schedule-history/history-export-mobile.png', fullPage: true });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({ path: 'test-results/schedule-history/history-export-desktop.png', fullPage: true });
});
