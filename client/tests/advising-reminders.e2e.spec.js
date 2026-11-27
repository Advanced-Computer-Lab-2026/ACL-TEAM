import { test, expect } from '@playwright/test';

const fixtureApi = 'http://127.0.0.1:5002';
const popup = (page) => page.getByRole('region', { name: 'Advising deadline reminder', exact: true });
// Notifications live only in the header bell's dropdown.
const bell = (page) => page.getByRole('button', { name: /^Notifications/ });
const bellItems = (page) => page.getByRole('region', { name: 'Notifications', exact: true }).getByRole('listitem');
async function login(page, account = 'advisor') {
  await page.goto('/login');
  await page.getByLabel('GUC email').fill(`${account}@guc.edu.eg`);
  await page.getByLabel('Password', { exact: true }).fill('ReminderTest123!');
  const loaded = page.waitForResponse((response) => response.url().endsWith('/api/advising-reminders'));
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  expect((await loaded).ok()).toBeTruthy();
  await expect(page).toHaveURL(new RegExp(`/${account}$`));
}
async function notificationList(page) {
  return page.evaluate(async () => {
    const response = await fetch('/api/notifications?category=advising_deadline', {
      headers: { Authorization: `Bearer ${localStorage.getItem('token')}` },
    });
    if (!response.ok) throw new Error(`Notifications returned ${response.status}`);
    return response.json();
  });
}
async function refreshPoll(page) {
  // The real listener catches up when the user returns to the tab; no API mocks.
  const loaded = page.waitForResponse((response) => response.url().endsWith('/api/advising-reminders'));
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  expect((await loaded).ok()).toBeTruthy();
}

test.beforeEach(async ({ request }) => {
  expect((await request.post(`${fixtureApi}/__e2e/reset`)).ok()).toBeTruthy();
});

test('advisor gets an automatic popup with only their open assignments; dismissal survives reload', async ({ page }) => {
  await login(page);
  await expect(popup(page)).toBeVisible();
  await expect(popup(page).getByRole('status')).toContainText('2 assigned schedules remain open');
  await expect(popup(page).getByRole('link', { name: 'Ada Open', exact: true })).toBeVisible();
  await expect(popup(page).getByRole('link', { name: 'Basil Not Started', exact: true })).toBeVisible();
  for (const name of ['Clara Processed', 'Dina Other Advisor', 'Iris Reassigned', 'Evan Unassigned', 'Farah Inactive Enrollment', 'Gina Deactivated']) {
    await expect(popup(page)).not.toContainText(name);
  }
  // Home is restored: the usual Shortcuts card, with no deadline section in main.
  await expect(page.locator('main').getByRole('heading', { name: 'Shortcuts', exact: true })).toBeVisible();
  await expect(page.locator('main').getByRole('heading', { name: 'Advising deadline', exact: true })).toHaveCount(0);
  await expect.poll(async () => (await notificationList(page)).length).toBe(1);
  await page.screenshot({ path: 'test-results/reminders/advisor-popup-desktop.png', fullPage: true });
  await popup(page).getByRole('link', { name: 'Ada Open', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Ada Open', exact: true })).toBeVisible();
  await expect(popup(page)).toBeVisible();
  await popup(page).getByRole('button', { name: 'Dismiss advising reminder' }).click();
  await expect(popup(page)).toHaveCount(0);
  await expect.poll(async () => {
    const list = await notificationList(page);
    return list.length === 1 && list[0].read;
  }).toBe(true);
  await refreshPoll(page);
  await expect(popup(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Ada Open', exact: true })).toBeVisible();
  await refreshPoll(page);
  await expect(popup(page)).toHaveCount(0);
  // The reminder stays in the bell's history, already read.
  await bell(page).click();
  const reminder = bellItems(page).filter({ hasText: '2 assigned schedules remain open' });
  await expect(reminder).toHaveCount(1);
  await expect(reminder.getByRole('button', { name: /^Mark as read/ })).toHaveCount(0);
});

test('coordinator popup includes all current assignments and links to the right student', async ({ page }) => {
  await login(page, 'coordinator');
  await expect(popup(page).getByRole('status')).toContainText('4 assigned schedules remain open');
  await expect(popup(page)).toContainText('Omar Advisor');
  await expect(popup(page)).toContainText('Nora Advisor');
  await expect(popup(page).getByRole('link', { name: 'Iris Reassigned' })).toBeVisible();
  await expect(page.locator('main').getByRole('heading', { name: 'Shortcuts', exact: true })).toBeVisible();
  await expect(page.locator('main').getByRole('heading', { name: 'Advising deadline', exact: true })).toHaveCount(0);
  expect((await notificationList(page))[0].message).toContain('4 assigned schedules remain open');
  await page.screenshot({ path: 'test-results/reminders/coordinator-popup-desktop.png', fullPage: true });
  await popup(page).getByRole('link', { name: 'Dina Other Advisor' }).click();
  await expect(page.getByRole('heading', { name: 'Dina Other Advisor', exact: true })).toBeVisible();
});

test('a newly due reminder pops up while the advisor is on another page', async ({ page, request }) => {
  await request.post(`${fixtureApi}/__e2e/deadline`, { data: { deadline: new Date(Date.now() + 12 * 86400000).toISOString() } });
  await login(page);
  await expect(popup(page)).toHaveCount(0);
  await page.goto('/advisor/students');
  await request.post(`${fixtureApi}/__e2e/deadline`, { data: { deadline: new Date(Date.now() + 3 * 86400000).toISOString() } });
  await expect.poll(async () => (await notificationList(page)).length).toBe(2);
  await refreshPoll(page);
  await expect(popup(page)).toBeVisible();
  await expect(page).toHaveURL(/\/advisor\/students$/);
  await expect(popup(page)).toContainText('Ada Open');
  await refreshPoll(page);
  await expect(popup(page)).toHaveCount(1);
  expect(await notificationList(page)).toHaveLength(2);
});

test('processing and reopening through the real student UI updates the popup', async ({ page }) => {
  await login(page);
  await popup(page).getByRole('link', { name: 'Ada Open', exact: true }).click();
  await page.getByRole('button', { name: 'Mark schedule processed', exact: true }).click();
  await expect(page.getByText('Schedule processed and student notified.', { exact: true })).toBeVisible();
  await refreshPoll(page);
  await expect(popup(page).getByRole('status')).toContainText('1 assigned schedule remains open');
  await expect(popup(page)).not.toContainText('Ada Open');
  await page.getByRole('button', { name: 'Reopen schedule', exact: true }).click();
  await expect(page.getByText('Schedule reopened and student notified.', { exact: true })).toBeVisible();
  await refreshPoll(page);
  await expect(popup(page).getByRole('status')).toContainText('2 assigned schedules remain open');
  await expect(popup(page)).toContainText('Reopened');
});

for (const scenario of ['processed', 'distant', 'expired', 'missing']) {
  test(`does not pop up for ${scenario} schedules or deadlines`, async ({ page, request }) => {
    if (scenario === 'processed') await request.post(`${fixtureApi}/__e2e/process-all`);
    else await request.post(`${fixtureApi}/__e2e/deadline`, { data: scenario === 'missing' ? { missing: true }
      : { deadline: new Date(Date.now() + (scenario === 'distant' ? 12 : -2) * 86400000).toISOString() } });
    await login(page);
    await refreshPoll(page);
    await expect(popup(page)).toHaveCount(0);
    await expect(page.locator('main').getByRole('heading', { name: 'Shortcuts', exact: true })).toBeVisible();
  });
}

test('marking the reminder read in the bell closes the popup and keeps it in history', async ({ page }) => {
  await login(page);
  await expect(popup(page)).toBeVisible();
  await bell(page).click();
  const reminder = bellItems(page).filter({ hasText: 'assigned schedules remain open' });
  await expect(reminder).toHaveCount(1);
  await reminder.getByRole('button', { name: /^Mark as read/ }).click();
  await expect(popup(page)).toHaveCount(0);
  await refreshPoll(page);
  await expect(popup(page)).toHaveCount(0);
  await expect(reminder).toHaveCount(1);
  await page.goto('/advisor/students');
  await refreshPoll(page);
  await expect(popup(page)).toHaveCount(0);
});

test('popup fits mobile and landscape viewports, stays until dismissed, and supports keyboard actions', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  await login(page);
  await expect(popup(page)).toBeVisible();
  await page.clock.fastForward(10000);
  await expect(popup(page)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  let bounds = await popup(page).boundingBox();
  expect(bounds.x).toBeGreaterThanOrEqual(0);
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(812);
  await popup(page).getByRole('button', { name: 'Dismiss advising reminder' }).focus();
  await page.keyboard.press('Tab');
  await expect(popup(page).getByRole('link', { name: 'Ada Open', exact: true })).toBeFocused();
  await page.screenshot({ path: 'test-results/reminders/advisor-popup-mobile.png' });
  await page.setViewportSize({ width: 812, height: 375 });
  bounds = await popup(page).boundingBox();
  expect(bounds.y + bounds.height).toBeLessThanOrEqual(375);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await popup(page).getByRole('button', { name: 'Dismiss advising reminder' }).focus();
  await page.keyboard.press('Enter');
  await expect(popup(page)).toHaveCount(0);
});
