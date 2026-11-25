import { test, expect } from '@playwright/test';

const requestId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const listPath = '/advising-student/extra-hours';
const paidMessage = 'This request is already paid. No further payment is needed.';
const request = (status) => ({
  _id: requestId, code: 'EHR-RETRY-QA',
  advisor: { fullName: 'QA Advisor' }, term: { name: 'Winter', academicYear: '2026/2027' },
  decision: { status: 'Approved' }, settlement: { status }, hoursActive: status === 'Paid',
  items: [{ code: 'CSEN 703', name: 'Algorithms', creditHours: 3, pricePerHour: 800, subtotal: 2400 }],
  totalCost: 2400, requestedHours: 3, submittedAt: '2026-11-17T12:00:00Z', history: [],
});
const record = (status) => ({
  _id: status, request: requestId, requestCode: 'EHR-RETRY-QA',
  courses: [{ code: 'CSEN 703', creditHours: 3 }], amount: 2400,
  option: 'Pay now', method: 'Gateway', status, reference: `QA-${status}`,
  relevantDate: status === 'Paid' ? '2026-11-17T12:34:56Z' : '2026-11-17T12:30:12Z',
});

async function setup(page, { initial = 'Paid', latest = initial, paidRecord = true, failCheck = false, statuses } = {}) {
  let listReads = 0;
  const writes = [];
  const errors = [];
  const history = statuses ? statuses.map(record) : [record('Failed'), ...(paidRecord ? [record('Paid')] : [])];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
  await page.addInitScript(() => {
    localStorage.setItem('token', 'qa-token');
    localStorage.setItem('user', JSON.stringify({ role: 'Advising Student', fullName: 'Retry QA' }));
  });
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() !== 'GET') {
      writes.push(path);
      return route.fulfill({ status: 500, json: { message: 'Unexpected write in read-only UI test' } });
    }
    if (path === '/api/extra-hours-requests') {
      listReads += 1;
      if (failCheck && listReads > 1) return route.fulfill({ status: 503, json: { message: 'Payment status temporarily unavailable' } });
      return route.fulfill({ json: { requests: [request(listReads === 1 ? initial : latest)] } });
    }
    if (path === `/api/extra-hours-requests/${requestId}`) return route.fulfill({ json: {
      request: request(latest), records: history,
      settlement: { canSettle: latest !== 'Paid', walletBalance: 0, walletSufficient: false },
    } });
    const fixtures = {
      '/api/financial-records/mine': { records: history },
      '/api/notifications/unread-count': { count: 0 },
      '/api/notifications': [],
      '/api/users/profile': { fullName: 'Retry QA', role: 'Advising Student', isActive: true },
      '/api/my-advisor': { advisor: null },
      '/api/students/me/registered-courses': { courses: [], totalRegisteredCreditHours: 0 },
      '/api/preferences/me': { deadline: { open: true, date: null }, preferences: null },
      '/api/wallet': { balance: 0 },
      '/api/wallet/transactions': { transactions: [] },
    };
    return route.fulfill({ json: fixtures[path] || {} });
  });
  return { writes, errors };
}

for (const width of [375, 768, 1024, 1440]) {
  test(`paid request retry stays on list and shows top alert at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const { writes, errors } = await setup(page);
    await page.goto(listPath);
    const retry = page.getByRole('link', { name: 'Retry payment', exact: true });
    await retry.focus();
    await expect(retry).toBeFocused();
    await retry.press('Enter');
    const alert = page.getByRole('alert').filter({ hasText: paidMessage });
    await expect(alert).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${listPath}$`));
    await expect(page.locator('.payment-retry-notice')).toHaveCSS('position', 'fixed');
    const box = await alert.boundingBox();
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y).toBeLessThan(50);
    await expect(page.locator('.payment-retry-notice')).toHaveCSS('opacity', '1');
    await page.screenshot({ path: `${process.env.TEMP}/acl-paid-retry-audit/paid-retry-${width}.png` });
    await page.getByRole('button', { name: 'Dismiss', exact: true }).click();
    await expect(alert).toHaveCount(0);
    await retry.click();
    await expect(alert).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(alert).toHaveCount(0);
    expect(writes).toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('rechecks stale history when another tab has paid the request', async ({ page }) => {
  const { writes, errors } = await setup(page, { initial: 'Failed', latest: 'Paid', paidRecord: false });
  await page.goto(listPath);
  await page.getByRole('link', { name: 'Retry payment', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText(paidMessage);
  await expect(page).toHaveURL(new RegExp(`${listPath}$`));
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test('unpaid failed request can still open its payment page', async ({ page }) => {
  const { writes, errors } = await setup(page, { initial: 'Failed', paidRecord: false });
  await page.goto(listPath);
  await page.getByRole('link', { name: 'Retry payment', exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`${listPath}/${requestId}$`));
  await expect(page.getByRole('heading', { name: 'Choose how to pay', exact: true })).toBeVisible();
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

test('failed status check keeps the student on the list', async ({ page }) => {
  await setup(page, { initial: 'Failed', paidRecord: false, failCheck: true });
  await page.goto(listPath);
  await page.getByRole('link', { name: 'Retry payment', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Payment status temporarily unavailable');
  await expect(page).toHaveURL(new RegExp(`${listPath}$`));
});

test('top alert respects reduced motion', async ({ page }) => {
  await setup(page);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(listPath);
  await page.getByRole('link', { name: 'Retry payment', exact: true }).click();
  await expect(page.locator('.payment-retry-notice')).toHaveCSS('animation-name', 'none');
});

test('all payment statuses show their own times including seconds on list and detail', async ({ page }) => {
  const statuses = ['Paid', 'Failed', 'Cancelled', 'Pending', 'Outstanding', 'Refunded'];
  const { writes, errors } = await setup(page, { statuses });
  await page.goto(listPath);
  for (const status of statuses) {
    await expect(page.getByRole('row').filter({ hasText: `QA-${status}` })).toContainText(`17 Nov 2026, ${status === 'Paid' ? '14:34:56' : '14:30:12'} (Cairo)`);
  }
  await page.screenshot({ path: `${process.env.TEMP}/acl-paid-retry-audit/payment-times-list.png`, fullPage: true });
  await page.goto(`${listPath}/${requestId}`);
  for (const status of statuses) {
    await expect(page.getByRole('row').filter({ hasText: `QA-${status}` })).toContainText(`17 Nov 2026, ${status === 'Paid' ? '14:34:56' : '14:30:12'} (Cairo)`);
  }
  await page.screenshot({ path: `${process.env.TEMP}/acl-paid-retry-audit/payment-times-detail.png`, fullPage: true });
  expect(writes).toEqual([]);
  expect(errors).toEqual([]);
});

for (const width of [375, 1440]) {
  test(`shared styles leave home, form and login usable at ${width}px`, async ({ page }) => {
    const { errors } = await setup(page);
    await page.setViewportSize({ width, height: 900 });
    for (const path of ['/advising-student', '/advising-student/preferences', '/login']) {
      await page.goto(path);
      await expect(page.locator('h1')).toBeVisible();
      await expect(page.locator('.payment-retry-notice')).toHaveCount(0);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await page.screenshot({ path: `${process.env.TEMP}/acl-paid-retry-audit/smoke-${path.split('/').pop()}-${width}.png`, fullPage: true });
    }
    expect(errors).toEqual([]);
  });
}
