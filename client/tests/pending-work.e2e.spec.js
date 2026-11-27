import { test, expect } from '@playwright/test';
const api = 'http://127.0.0.1:5003';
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
const row = (page, name) => page.getByRole('row').filter({ has: page.getByRole('link', { name, exact: true }) });
const toggle = (page, name) => row(page, name).getByRole('button', { name: `Details for ${name}`, exact: true });
const details = (page, name) => page.getByRole('region', { name: `Details for ${name}`, exact: true });
async function login(page) {
  await page.goto('/login');
  await page.getByLabel('GUC email').fill('coordinator@guc.edu.eg');
  await page.getByLabel('Password', { exact: true }).fill('WorkflowTest123!');
  await page.getByRole('button', { name: 'Log in', exact: true }).click();
  await expect(page).toHaveURL(/\/coordinator$/);
  await page.goto('/coordinator/pending-work');
  await expect(page.getByRole('heading', { name: 'Pending work', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Refresh dashboard' })).toBeEnabled();
}
test.beforeEach(async ({ request }) => { expect((await request.post(`${api}/__e2e/reset`)).ok()).toBeTruthy(); });

test('general pending-work search matches students while the Advisor filter selects the Advisor', async ({ page }) => {
  await page.route('**/api/pending-work', async (route) => {
    const response = await route.fetch();
    const data = await response.json();
    data.graduationPlanRequests = [
      {
        _id: 'plan-ada',
        student: { _id: 'student-ada', fullName: 'Ada Plan Student', studentId: '70-12345', email: 'ada.student@guc.edu.eg' },
        advisor: { _id: 'advisor-alex', fullName: 'Alex Advisor', email: 'alex.advisor@guc.edu.eg' },
        status: 'Submitted',
        terms: [],
        totalCreditHours: 0,
        remainingCourseCount: 0,
      },
      {
        _id: 'plan-basma',
        student: { _id: 'student-basma', fullName: 'Basma Plan Student', studentId: '70-67890', email: 'basma.student@guc.edu.eg' },
        advisor: { _id: 'advisor-samira', fullName: 'Samira Advisor', email: 'samira.advisor@guc.edu.eg' },
        status: 'Submitted',
        terms: [],
        totalCreditHours: 0,
        remainingCourseCount: 0,
      },
    ];
    data.students = data.graduationPlanRequests.map((plan) => ({
      _id: plan.student._id,
      fullName: plan.student.fullName,
      studentId: plan.student.studentId,
      email: plan.student.email,
      studentType: 'Advising Student',
      advisor: plan.advisor,
      workflowStatus: 'Graduation plan submitted',
      blockingStep: 'Coordinator must review graduation plan',
      complete: false,
      needsAction: true,
      pendingCount: 1,
      requests: [{
        type: 'graduation_plan',
        label: 'Graduation-plan review',
        status: 'Submitted',
        pending: true,
        description: 'Graduation plan is awaiting Coordinator review',
        reference: plan._id,
      }],
    }));
    data.summary = { students: 2, needsAction: 2, pendingRequests: 2, completed: 0 };
    await route.fulfill({ response, json: data });
  });
  await login(page);

  await page.getByRole('button', { name: /^Awaiting action/ }).click();
  const search = await searchBox(page, 'Search students');
  const tasks = page.getByRole('table', { name: 'Pending tasks', exact: true }).locator('tbody tr');
  await expect(tasks).toHaveCount(2);
  await expect(page.getByLabel("Response note for Ada Plan Student's graduation plan")).toBeVisible();
  await expect(page.getByLabel("Response note for Basma Plan Student's graduation plan")).toBeVisible();

  await search.fill('70-12345');
  await expect(tasks).toHaveCount(1);
  await expect(tasks.first()).toContainText('Ada Plan Student');

  await search.fill('ada.student@guc.edu.eg');
  await expect(tasks).toHaveCount(1);
  await expect(tasks.first()).toContainText('Ada Plan Student');

  await search.fill('Basma Plan Student');
  await expect(tasks).toHaveCount(1);
  await expect(tasks.first()).toContainText('Basma Plan Student');

  await search.fill('Samira Advisor');
  await expect(tasks).toHaveCount(0);
  await search.fill('');
  await inFilters(page, (f) => f.getByLabel('Advisor', { exact: true }).selectOption({ label: 'Samira Advisor' }));
  await expect(tasks).toHaveCount(1);
  await expect(tasks.first()).toContainText('Basma Plan Student');

  await (await searchBox(page, 'Search students')).fill('not-found');
  await expect(tasks).toHaveCount(0);
  await expect(page.getByText('No pending tasks match these filters. Use Awaiting action to see all pending tasks.')).toBeVisible();
});

async function workflowSnapshot(page) {
  return page.evaluate(async () => {
    const response = await fetch('/api/pending-work', { headers: { Authorization: `Bearer ${localStorage.getItem('token')}` } });
    if (!response.ok) throw new Error(`Pending work returned ${response.status}`);
    return response.json();
  });
}

test('Awaiting action opens every counted pending task and excludes completed items', async ({ page }) => {
  await login(page);
  const data = await workflowSnapshot(page);
  const card = page.getByRole('button', { name: /^Awaiting action/ });
  await expect(card.locator('strong')).toHaveText(String(data.summary.pendingRequests));
  // The card is a global count, so a previous student filter must not hide its items.
  await (await searchBox(page, 'Search students')).fill('Gamal');
  await card.click();
  const heading = page.getByRole('heading', { name: 'Tasks awaiting action', exact: true });
  await expect(heading).toBeFocused();
  await expect(card).toHaveAttribute('aria-pressed', 'true');
  await expect((await searchBox(page, 'Search students'))).toHaveValue('');
  await expect(page.getByLabel('Group by', { exact: true })).toHaveValue('requestType');
  const tables = page.getByRole('table', { name: 'Pending tasks', exact: true });
  await expect(tables.locator('tbody tr')).toHaveCount(data.summary.pendingRequests);
  await expect(page.getByRole('status')).toContainText(`${data.summary.pendingRequests} of ${data.summary.pendingRequests} pending tasks`);
  await expect(page.getByRole('region', { name: 'Group swap tasks' })).not.toContainText('Basma Completed Swap');
  await expect(page.getByRole('region', { name: 'Extra-hours approval tasks' })).not.toContainText('Jana Processing');
  expect((await tables.allTextContents()).join(' ')).not.toContain('Karim Processed');
  const changes = data.students.find((student) => student.fullName === 'Gamal Changes');
  expect(changes.pendingCount).toBeGreaterThan(1);
  await expect(tables.getByRole('link', { name: 'Gamal Changes', exact: true })).toHaveCount(changes.pendingCount);
  const bounds = await heading.boundingBox();
  const header = await page.locator('.app-header').boundingBox();
  expect(bounds.y).toBeGreaterThanOrEqual(header.y + header.height);
  await page.screenshot({ path: 'test-results/pending-work/pending-tasks-desktop.png' });
});

test('pending tasks support filtering, grouping, reload and relevant follow-up links', async ({ page }) => {
  await login(page);
  const data = await workflowSnapshot(page);
  await page.getByRole('button', { name: /^Awaiting action/ }).click();
  await inFilters(page, (f) => f.getByLabel('Request type', { exact: true }).selectOption('slot_change'));
  await expect(page.getByRole('table', { name: 'Pending tasks' }).locator('tbody tr')).toHaveCount(1);
  await expect(page.getByRole('status')).toContainText('1 of');
  await page.getByLabel('Group by', { exact: true }).selectOption('advisor');
  await expect(page.getByRole('region', { name: 'Dr. Omar Hassan tasks' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('button', { name: /^Awaiting action/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByLabel('Request type', { exact: true })).toHaveValue('slot_change');
  await expect(page.getByLabel('Group by', { exact: true })).toHaveValue('advisor');
  await page.getByRole('table', { name: 'Pending tasks' }).getByRole('link', { name: 'Gamal Changes', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Gamal Changes', exact: true })).toBeVisible();
  await page.goBack();
  await inFilters(page, (f) => f.getByLabel('Request type', { exact: true }).selectOption('removal'));
  await page.getByRole('table', { name: 'Pending tasks' }).getByRole('link', { name: 'Open request', exact: true }).click();
  await expect(page).toHaveURL(/\/mandatory-course-removal-requests\//);
  await page.goBack();
  await page.getByRole('button', { name: /^Awaiting action/ }).click();
  const advisor = data.students.find((student) => student.fullName === 'Gamal Changes').advisor._id;
  await inFilters(page, (f) => f.getByLabel('Advisor', { exact: true }).selectOption(advisor));
  const expected = data.students.filter((student) => student.advisor?._id === advisor)
    .reduce((count, student) => count + student.pendingCount, 0);
  await expect(page.getByRole('table', { name: 'Pending tasks' }).locator('tbody tr')).toHaveCount(expected);
  await inFilters(page, (f) => f.getByLabel('Student type', { exact: true }).selectOption('Normal Student'));
  await expect(page.getByRole('table', { name: 'Pending tasks' }).locator('tbody tr')).toHaveCount(1);
  await page.getByRole('button', { name: /^All students/ }).click();
  await expect(page.getByRole('heading', { name: 'Tasks awaiting action', exact: true })).toHaveCount(0);
  await expect(page.getByRole('table', { name: 'Student workflows' }).first()).toBeVisible();
});

test('task card is keyboard accessible on mobile and has clear filtered/empty states', async ({ page, request }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await login(page);
  await page.getByRole('button', { name: /^Awaiting action/ }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Tasks awaiting action', exact: true })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'test-results/pending-work/pending-tasks-mobile.png' });
  await (await searchBox(page, 'Search students')).fill('no-such-student');
  await expect(page.getByText('No pending tasks match these filters. Use Awaiting action to see all pending tasks.')).toBeVisible();
  await page.getByRole('button', { name: /^Awaiting action/ }).click();
  await expect(page.getByRole('table', { name: 'Pending tasks' }).first()).toBeVisible();
  await request.post(`${api}/__e2e/empty`);
  await page.getByRole('button', { name: 'Refresh dashboard' }).click();
  await expect(page.getByText('No tasks are awaiting action. You’re all caught up.')).toBeVisible();
  await expect(page.getByRole('table', { name: 'Pending tasks' })).toHaveCount(0);
});

test('Coordinator sees every student and all system-derived stages, with completed swap history', async ({ page }) => {
  await login(page);
  await expect(page.getByRole('status')).toContainText('14 of 14 students');
  for (const [name, status] of [['Ali Open Swap', 'Swap Request Open'], ['Basma Completed Swap', 'Swap Completed'],
    ['Eman Draft', 'Draft'], ['Farah Review', 'Ready for Student Review'], ['Gamal Changes', 'Change Request Pending'],
    ['Hana Approval', 'Pending Approval'], ['Ibrahim Settlement', 'Awaiting Payment Choice'], ['Jana Processing', 'Ready to Process'],
    ['Karim Processed', 'Processed'], ['Nader Deferred', 'Deferred to Next Installment']]) {
    await expect(row(page, name)).toContainText(status);
  }
  await expect(page.locator('main')).not.toContainText('FORGED');
  await expect(page.locator('main')).not.toContainText('MANUAL OVERRIDE');
  await toggle(page, 'Basma Completed Swap').click();
  await expect(toggle(page, 'Basma Completed Swap')).toHaveAttribute('aria-expanded', 'true');
  await expect(details(page, 'Basma Completed Swap')).toContainText('Completed');
  await expect(details(page, 'Basma Completed Swap')).toContainText('Opened (history)');
  await expect(details(page, 'Basma Completed Swap').getByRole('listitem').filter({ hasText: 'Group swap · Completed' })).toBeVisible();
  await toggle(page, 'Gamal Changes').click();
  await expect(details(page, 'Gamal Changes')).toContainText('Mandatory removal');
  await expect(details(page, 'Gamal Changes').getByRole('listitem').filter({ hasText: 'Mandatory removal' })
    .getByRole('link', { name: 'View details' })).toBeVisible();
  await page.screenshot({ path: 'test-results/pending-work/desktop-dashboard.png', fullPage: true });
});

test('search, filters and all three groupings work and survive a reload', async ({ page, request }) => {
  const fixture = await (await request.post(`${api}/__e2e/reset`)).json();
  await login(page);
  await page.getByLabel('Group by', { exact: true }).selectOption('advisor');
  await expect(page.getByRole('region', { name: 'Dr. Omar Hassan workflows' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Unassigned workflows' })).toBeVisible();
  await inFilters(page, (f) => f.getByLabel('Advisor', { exact: true }).selectOption(fixture.otherAdvisor));
  await expect(page.getByRole('link', { name: 'Eman Draft', exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await inFilters(page, (f) => f.getByLabel('Student type', { exact: true }).selectOption('Advising Student'));
  await expect(page.getByRole('link', { name: 'Ali Open Swap', exact: true })).toHaveCount(0);
  await inFilters(page, (f) => f.getByLabel('Request type', { exact: true }).selectOption('slot_change'));
  await page.getByLabel('Group by', { exact: true }).selectOption('requestType');
  await expect(page.getByRole('region', { name: 'Slot change workflows' })).toBeVisible();
  await expect(page.getByRole('status')).toContainText('1 of 14 students');
  await page.reload();
  await expect(page.getByLabel('Group by', { exact: true })).toHaveValue('requestType');
  await expect(row(page, 'Gamal Changes')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await (await searchBox(page, 'Search students')).fill('70-00005');
  await expect(page.getByRole('status')).toContainText('1 of 14 students');
  await row(page, 'Eman Draft').getByRole('link', { name: 'Eman Draft' }).click();
  await expect(page.getByRole('heading', { name: 'Eman Draft', exact: true })).toBeVisible();
});

test('real Advisor actions update the Coordinator dashboard without allowing direct status edits', async ({ page, request }) => {
  const fixture = await (await request.post(`${api}/__e2e/reset`)).json();
  await login(page);
  const account = await (await request.post(`${api}/api/auth/login`, { data: { email: 'advisor@guc.edu.eg', password: 'WorkflowTest123!' } })).json();
  const headers = { Authorization: `Bearer ${account.token}` };
  expect((await request.patch(`${api}/api/pending-work`, { headers, data: { workflowStatus: 'Processed' } })).status()).toBe(404);
  expect((await request.get(`${api}/api/pending-work`, { headers })).status()).toBe(403);
  expect((await request.post(`${api}/api/students/${fixture.draft}/schedule-review`, { headers, data: { status: 'Ready for Student Review' } })).ok()).toBeTruthy();
  await page.getByRole('button', { name: 'Refresh dashboard' }).click();
  await expect(row(page, 'Eman Draft')).toContainText('Ready for Student Review');
  expect((await request.post(`${api}/api/students/${fixture.draft}/schedule-lifecycle`, { headers, data: { action: 'processed' } })).ok()).toBeTruthy();
  await page.getByRole('button', { name: 'Refresh dashboard' }).click();
  await expect(row(page, 'Eman Draft')).toContainText('Processed');
  await page.getByRole('button', { name: /^Completed/ }).click();
  await expect(row(page, 'Eman Draft')).toBeVisible();
  await expect(row(page, 'Farah Review')).toHaveCount(0);
  await page.getByRole('button', { name: /^Need follow-up/ }).click();
  await expect(row(page, 'Eman Draft')).toHaveCount(0);
  await expect(row(page, 'Farah Review')).toBeVisible();
});

test('empty results, no students and failed requests have clear recovery paths', async ({ page, request }) => {
  await login(page);
  await (await searchBox(page, 'Search students')).fill('no-match-exists');
  await expect(page.getByText('No students match these filters. Reset filters to see every student.')).toBeVisible();
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await page.route('**/api/pending-work', (route) => route.abort());
  await page.getByRole('button', { name: 'Refresh dashboard' }).click();
  await expect(page.getByRole('alert')).toContainText('Showing the last successful snapshot');
  await page.unroute('**/api/pending-work');
  await page.getByRole('button', { name: 'Refresh dashboard' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
  await request.post(`${api}/__e2e/empty`);
  await page.getByRole('button', { name: 'Refresh dashboard' }).click();
  await expect(page.getByText('No student accounts have been added yet.')).toBeVisible();
});

test('mobile cards fit the viewport and grouping is operable with a keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await login(page);
  await (await searchBox(page, 'Search students')).fill('Gamal');
  await expect(row(page, 'Gamal Changes')).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByLabel('Group by', { exact: true }).focus();
  await page.keyboard.press('End'); await page.keyboard.press('Enter');
  await expect(page.getByRole('region', { name: 'Dr. Omar Hassan workflows' })).toBeVisible();
  await toggle(page, 'Gamal Changes').focus();
  await page.keyboard.press('Enter');
  await expect(details(page, 'Gamal Changes').getByRole('listitem').filter({ hasText: 'Mandatory removal' })
    .getByRole('link', { name: 'View details' })).toBeVisible();
  await page.screenshot({ path: 'test-results/pending-work/mobile-dashboard.png', fullPage: true });
  await page.setViewportSize({ width: 812, height: 375 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
