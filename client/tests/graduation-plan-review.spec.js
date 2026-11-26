import { test, expect } from '@playwright/test';

const studentId = 'aaaaaaaaaaaaaaaaaaaaaaaa';
const planId = 'bbbbbbbbbbbbbbbbbbbbbbbb';
const reviewPath = `/coordinator/students/${studentId}/graduation-plan`;
const note = 'Reviewed all remaining courses and their term assignments.';

async function setup(page, { role = 'Coordinator', status = 'Submitted', rejectSave = false } = {}) {
  const student = { _id: studentId, id: studentId, fullName: 'QA Student', studentId: '61-12345',
    email: 'student@example.test', role: 'Advising Student', studentType: 'Advising Student',
    advisor: { _id: 'cccccccccccccccccccccccc', fullName: 'QA Advisor' }, accountStatus: 'Active',
    isActive: true, enrollmentStatus: 'active', workflowStatus: 'Graduation plan pending',
    needsAction: true, complete: false, pendingCount: 1,
    requests: [{ type: 'graduation_plan', reference: planId, label: 'Graduation-plan review', status: 'Submitted', pending: true, description: 'Review submitted plan' }] };
  const state = { status, mutations: [], errors: [] };
  const plan = () => ({ _id: planId, student, advisor: student.advisor, status: state.status,
    remainingCourseCount: 1, totalCreditHours: 4, generatedAt: '2026-11-26T00:00:00Z', submittedAt: '2026-11-26T01:00:00Z',
    assumptions: [], unassignedCourses: [], coordinatorDecision: state.decision || {},
    terms: [{ name: 'Spring', academicYear: '2026/2027', creditHours: 4, creditHourLimit: 24,
      courses: [{ code: 'CSEN 901', name: 'Artificial Intelligence', creditHours: 4 }] }] });
  page.on('pageerror', (error) => state.errors.push(error.message));
  await page.addInitScript(({ role, studentId }) => {
    localStorage.setItem('token', 'qa-token');
    localStorage.setItem('user', JSON.stringify({ id: studentId, role, fullName: 'Review QA' }));
  }, { role, studentId });
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
  await page.route('**/api/**', async (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (req.method() !== 'GET') {
      state.mutations.push({ method: req.method(), path, body: req.postDataJSON() });
      if (path !== `/api/graduation-plans/${studentId}` || req.method() !== 'PATCH') {
        return route.fulfill({ status: 500, json: { message: 'Unexpected mutation' } });
      }
      if (rejectSave) return route.fulfill({ status: 400, json: { message: 'This plan extends beyond the next year and cannot be accepted.' } });
      const decision = req.postDataJSON().graduationPlanDecision;
      state.status = decision.status === 'Accepted' ? 'Accepted' : 'Draft';
      state.decision = { decision: decision.status, responseNote: decision.responseNote };
      return route.fulfill({ json: { plan: plan(), message: 'Decision recorded' } });
    }
    if (path === `/api/graduation-plans/${studentId}/view`) {
      if (role === 'Coordinator' && state.status === 'Draft') return route.fulfill({ status: 404, json: { message: 'Graduation plan not found' } });
      return route.fulfill({ json: { student, plan: plan() } });
    }
    if (path === '/api/graduation-plans') return route.fulfill({ json: { plans: [plan()], advisors: [student.advisor] } });
    if (path === `/api/students/${studentId}`) return route.fulfill({ json: student });
    if (path === '/api/pending-work') return route.fulfill({ json: {
      students: [student], graduationPlanRequests: [plan()], exitExamRequests: [],
      summary: { students: 1, needsAction: 1, pendingRequests: 1, completed: 0 },
      requestTypes: { graduation_plan: 'Graduation-plan review' }, generatedAt: '2026-11-26T01:00:00Z',
    } });
    if (path === '/api/notifications/unread-count') return route.fulfill({ json: { count: 0 } });
    if (path === '/api/notifications') return route.fulfill({ json: [] });
    return route.fulfill({ json: {} });
  });
  return state;
}

async function openReview(page, flow) {
  if (flow === 'plans') {
    await page.goto('/coordinator/graduation-plans');
    await page.getByRole('link', { name: 'QA Student', exact: true }).click();
  } else {
    await page.goto('/coordinator/pending-work');
    await page.getByRole('link', { name: 'QA Student', exact: true }).click();
    await page.getByRole('link', { name: 'View graduation plan', exact: true }).click();
  }
  await expect(page).toHaveURL(new RegExp(`${reviewPath}$`));
  await expect(page.getByRole('heading', { name: 'Review graduation plan', exact: true })).toBeVisible();
}

for (const width of [375, 768, 1024, 1440]) {
  for (const flow of ['plans', 'pending-work']) {
    for (const decision of ['Accepted', 'Rejected']) {
      test(`${flow}: ${decision} from plan review at ${width}px`, async ({ page }) => {
        const state = await setup(page);
        await page.setViewportSize({ width, height: 900 });
        await openReview(page, flow);
        await expect(page.getByRole('button', { name: 'Accept plan', exact: true })).toBeDisabled();
        await expect(page.getByRole('button', { name: 'Reject plan', exact: true })).toBeDisabled();
        const response = page.getByRole('textbox', { name: 'Response note', exact: true });
        await response.fill('  ');
        await expect(page.getByRole('button', { name: 'Accept plan', exact: true })).toBeDisabled();
        await response.fill(note);
        await response.focus();
        await expect(response).toBeFocused();
        if (width === 375 || width === 1440) {
          await page.screenshot({ path: `${process.env.TEMP}/acl-graduation-review-audit/${flow}-${decision}-${width}.png`, fullPage: true });
        }
        if (decision === 'Accepted') {
          await page.getByRole('button', { name: 'Accept plan', exact: true }).click();
          await expect(page.getByText('Accepted', { exact: true })).toBeVisible();
          await expect(page.getByRole('heading', { name: 'Coordinator response', exact: true })).toBeVisible();
          await expect(page.getByText(note, { exact: true })).toBeVisible();
          await page.reload();
          await expect(page.getByText('Accepted', { exact: true })).toBeVisible();
        } else {
          await page.getByRole('button', { name: 'Reject plan', exact: true }).click();
          await expect(page.getByRole('dialog', { name: 'Reject graduation plan?' })).toBeVisible();
          await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).press('Escape');
          await expect(page.getByRole('dialog')).toHaveCount(0);
          expect(state.mutations).toHaveLength(0);
          await page.getByRole('button', { name: 'Reject plan', exact: true }).click();
          await page.getByRole('dialog').getByRole('button', { name: 'Reject plan', exact: true }).click();
          await expect(page.getByRole('status').filter({ hasText: 'Graduation plan rejected and returned to the Advisor as a private draft. Response:' })).toContainText(note);
          await expect(page.getByText(/CSEN 901/)).toHaveCount(0);
        }
        await expect(page.getByRole('heading', { name: 'Review graduation plan', exact: true })).toHaveCount(0);
        expect(state.mutations).toEqual([{ method: 'PATCH', path: `/api/graduation-plans/${studentId}`, body: {
          graduationPlanDecision: { status: decision, responseNote: note },
        } }]);
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        expect(state.errors).toEqual([]);
      });
    }
  }
}

test('backend validation failure keeps the plan submitted and preserves the response note', async ({ page }) => {
  const state = await setup(page, { rejectSave: true });
  await page.goto(reviewPath);
  await page.getByRole('textbox', { name: 'Response note', exact: true }).fill(note);
  await page.getByRole('button', { name: 'Accept plan', exact: true }).click();
  await expect(page.locator('.card').filter({ has: page.getByRole('heading', { name: 'Review graduation plan', exact: true }) }).getByRole('alert')).toContainText('extends beyond the next year');
  await expect(page.getByRole('textbox', { name: 'Response note', exact: true })).toHaveValue(note);
  await expect(page.getByText('Submitted', { exact: true })).toBeVisible();
  expect(state.status).toBe('Submitted');
});

for (const [role, path, status] of [
  ['Advisor', `/advisor/students/${studentId}/graduation-plan`, 'Submitted'],
  ['Advising Student', '/advising-student/graduation-plan', 'Accepted'],
  ['Coordinator', reviewPath, 'Accepted'],
]) {
  test(`${role} cannot decide a ${status} plan outside the review rules`, async ({ page }) => {
    const state = await setup(page, { role, status });
    await page.goto(path);
    await expect(page.getByRole('heading', { name: 'Graduation plan', exact: true })).toBeVisible();
    await expect(page.getByText(status, { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Accept plan', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Reject plan', exact: true })).toHaveCount(0);
    expect(state.mutations).toHaveLength(0);
    expect(state.errors).toEqual([]);
  });
}
