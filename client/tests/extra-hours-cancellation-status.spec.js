import { test, expect } from '@playwright/test';

const id = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const reason = 'Please cancel the charge because I will not take this course.';
const roles = [
  ['Coordinator', '/coordinator/extra-hours-requests'],
  ['Advisor', '/advisor/extra-hours-requests'],
  ['Advising Student', '/advising-student/extra-hours'],
];

async function setup(page, role, { kind = 'Cancellation' } = {}) {
  const state = { pending: true, writes: [], errors: [] };
  page.on('pageerror', (error) => state.errors.push(error.message));
  await page.addInitScript((role) => {
    localStorage.setItem('token', 'qa-token');
    localStorage.setItem('user', JSON.stringify({ role, fullName: 'Cancellation QA' }));
  }, role);
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
  await page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    if (route.request().method() !== 'GET') {
      state.writes.push(path);
      return route.fulfill({ status: 500, json: { message: 'Unexpected mutation in a display test' } });
    }
    const request = {
      _id: id, code: 'EHR-CANCEL-QA',
      student: { _id: 'bbbbbbbbbbbbbbbbbbbbbbbb', fullName: 'QA Student', studentId: '61-12345' },
      advisor: { fullName: 'QA Advisor' }, term: { name: 'Winter', academicYear: '2026/2027' },
      items: [{ code: 'CSEN 901', name: 'Artificial Intelligence', creditHours: 2, pricePerHour: 800, subtotal: 1600 }],
      requestedHours: 2, totalCost: 1600, decision: { status: 'Approved', note: 'Approved academically' },
      settlement: { option: 'Next installment', status: state.pending ? 'Deferred to Next Installment' : 'Cancelled' },
      hoursActive: state.pending, eligibility: { passed: true, notes: [] }, submittedAt: '2026-11-26T00:00:00Z',
      history: [state.pending
        ? { action: `${kind} requested`, by: { fullName: 'QA Student' }, note: reason, at: '2026-11-26T01:12:23Z' }
        : { action: 'Deferred charge cancelled', by: { fullName: 'QA Coordinator' }, note: reason, at: '2026-11-26T02:00:00Z' }],
    };
    const record = { _id: 'cccccccccccccccccccccccc', request: id, requestCode: request.code,
      amount: 1600, option: 'Next installment', status: state.pending ? 'Outstanding' : 'Cancelled',
      installment: 'Spring 2026/2027 installment', relevantDate: '2026-11-26T01:00:00Z', reference: 'DEF-QA', courses: request.items };
    if (path === '/api/extra-hours-requests') return route.fulfill({ json: {
      requests: [request], total: 1, filterOptions: { decisions: ['Approved'], settlementOptions: ['Next installment'], settlementStatuses: ['Deferred to Next Installment'], advisors: [] },
    } });
    if (path === `/api/extra-hours-requests/${id}`) return route.fulfill({ json: {
      request, records: [record], settlement: { canSettle: false },
    } });
    if (path === '/api/financial-records/mine') return route.fulfill({ json: { records: [record] } });
    if (path === '/api/notifications/unread-count') return route.fulfill({ json: { count: 0 } });
    return route.fulfill({ json: path === '/api/notifications' ? [] : {} });
  });
  return state;
}

for (const width of [375, 768, 1024, 1440]) {
  test(`Coordinator sees pending cancellation in request list and details at ${width}px`, async ({ page }) => {
    const state = await setup(page, 'Coordinator');
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/coordinator/extra-hours-requests');
    const row = page.getByRole('row').filter({ hasText: 'EHR-CANCEL-QA' });
    await expect(row).toContainText('Cancellation requested');
    await expect(row).toContainText('Approved');
    await expect(row).toContainText('Deferred to Next Installment');
    const link = row.getByRole('link', { name: 'EHR-CANCEL-QA' });
    await link.focus();
    await expect(link).toBeFocused();
    await link.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/coordinator/extra-hours-requests/${id}$`));
    await expect(page.getByRole('status').filter({ hasText: 'Cancellation requested — awaiting Coordinator review.' })).toContainText(reason);
    await expect(page.getByRole('row').filter({ hasText: 'Cancellation requested' })).toContainText('03:12:23');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: `${process.env.TEMP}/acl-cancellation-status-audit/coordinator-${width}.png`, fullPage: true });
    expect(state.errors).toEqual([]);
    expect(state.writes).toEqual([]);
  });
}

for (const [role, base] of roles.slice(1)) {
  for (const width of [375, 1440]) {
    test(`${role} sees cancellation progress at ${width}px`, async ({ page }) => {
      const state = await setup(page, role);
      await page.setViewportSize({ width, height: 900 });
      await page.goto(base);
      await expect(page.getByText('Cancellation requested', { exact: true }).first()).toBeVisible();
      await page.getByRole('link', { name: 'EHR-CANCEL-QA' }).first().click();
      await expect(page.getByRole('status').filter({ hasText: 'Cancellation requested — awaiting Coordinator review.' })).toContainText(reason);
      expect(state.errors).toEqual([]);
      expect(state.writes).toEqual([]);
    });
  }
}

test('resolved cancellation clears the pending badge and keeps reversal history', async ({ page }) => {
  const state = await setup(page, 'Coordinator');
  await page.goto(`/coordinator/extra-hours-requests/${id}`);
  await expect(page.getByText('Cancellation requested', { exact: true }).first()).toBeVisible();
  state.pending = false;
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Extra-hours request EHR-CANCEL-QA' })).toBeVisible();
  await expect(page.getByText('Cancellation requested', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('row').filter({ hasText: 'Deferred charge cancelled' })).toContainText(reason);
  await expect(page.getByText('Cancelled', { exact: true }).first()).toBeVisible();
});

test('pending refunds are also identified separately from academic approval', async ({ page }) => {
  await setup(page, 'Coordinator', { kind: 'Refund' });
  await page.goto(`/coordinator/extra-hours-requests/${id}`);
  await expect(page.getByRole('status').filter({ hasText: 'Refund requested — awaiting Coordinator review.' })).toContainText(reason);
  await expect(page.getByText('Approved', { exact: true }).first()).toBeVisible();
});
