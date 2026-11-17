import { test, expect } from '@playwright/test';

const draft = {
  status: 'Draft',
  generatedAt: '2026-11-14T00:00:00.000Z',
  remainingCourseCount: 2,
  totalCreditHours: 8,
  assumptions: [],
  terms: [
    {
      name: 'Spring',
      academicYear: '2026/2027',
      creditHourLimit: 6,
      approvedExtraHours: 0,
      creditHours: 4,
      courses: [{
        code: 'CSEN 101',
        name: 'Intro',
        creditHours: 4,
        prerequisites: [],
        conditionalPrerequisites: [],
        offeringSeasons: ['Spring', 'Winter'],
      }],
    },
    {
      name: 'Winter',
      academicYear: '2027/2028',
      creditHourLimit: 6,
      approvedExtraHours: 0,
      creditHours: 4,
      courses: [{
        code: 'CSEN 201',
        name: 'Advanced',
        creditHours: 4,
        prerequisites: ['CSEN 101'],
        conditionalPrerequisites: [],
        offeringSeasons: ['Winter', 'Spring'],
      }],
    },
    {
      name: 'Spring',
      academicYear: '2027/2028',
      creditHourLimit: 6,
      approvedExtraHours: 0,
      creditHours: 0,
      courses: [],
    },
  ],
};

const student = (id, fullName, studentId) => ({
  id,
  fullName,
  studentId,
  role: 'Advising Student',
});

test('shows an Advising Student their graduation plan only after Coordinator acceptance', async ({ page }) => {
  const studentId = 'student-one';
  const plan = {
    ...structuredClone(draft),
    status: 'Accepted',
    coordinatorDecision: { decision: 'Accepted' },
  };
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({
      id: 'student-one',
      role: 'Advising Student',
      fullName: 'Ada Student',
    }));
    localStorage.setItem('token', 'fixture');
  });
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith(`/graduation-plans/${studentId}/view`)) {
      return route.fulfill({
        json: {
          student: { id: studentId, fullName: 'Ada Student', studentId: '70-00001' },
          plan,
        },
      });
    }
    return route.fulfill({
      json: url.pathname.endsWith('/unread-count') ? { count: 0 } : null,
    });
  });

  await page.goto('/advising-student/graduation-plan', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { name: 'Graduation plan' })).toBeVisible();
  await expect(page.getByText('The Coordinator accepted this plan', { exact: false })).toBeVisible();
  await expect(page.getByText('CSEN 101')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Graduation plan' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to student details' })).toHaveCount(0);

  for (const width of [375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(width);
  }
});

test('shows an Advising Student that their graduation plan is not yet available', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({
      id: 'student-one',
      role: 'Advising Student',
      fullName: 'Ada Student',
    }));
    localStorage.setItem('token', 'fixture');
  });
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/graduation-plans/student-one/view')) {
      return route.fulfill({ status: 404, json: { message: 'Graduation plan not found' } });
    }
    return route.fulfill({
      json: url.pathname.endsWith('/unread-count') ? { count: 0 } : null,
    });
  });

  await page.goto('/advising-student/graduation-plan', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Your graduation plan will be visible here after the Coordinator accepts it.')).toBeVisible();
  await expect(page.getByText('CSEN 101')).toHaveCount(0);
});

test('generates plans per student and edits drafts without violating prerequisite order', async ({ page }) => {
  const entries = [
    { student: student('student-one', 'Ada Student', '70-00001'), plan: structuredClone(draft), failedCourses: [] },
    { student: student('student-two', 'Ben Student', '70-00002'), plan: null, failedCourses: [] },
  ];
  let generationTarget = '';
  let savedAssignments = null;

  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ role: 'Advisor', fullName: 'Test Advisor' }));
    localStorage.setItem('token', 'fixture');
  });
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path.endsWith('/graduation-plans/mine')) {
      return route.fulfill({ json: { students: entries } });
    }
    if (path.endsWith('/graduation-plans/student-two/generate')) {
      generationTarget = path;
      entries[1].plan = { ...structuredClone(draft), terms: [] };
      return route.fulfill({ json: { plan: entries[1].plan, saved: true } });
    }
    if (path.endsWith('/graduation-plans/student-one') && route.request().method() === 'PUT') {
      const body = route.request().postDataJSON();
      if (body.assignments) savedAssignments = body.assignments;
      if (body.status === 'Submitted') entries[0].plan.status = 'Submitted';
      return route.fulfill({ json: { message: 'Graduation plan updated.', plan: entries[0].plan } });
    }
    return route.fulfill({
      json: path.endsWith('/unread-count') ? { count: 0 } : null,
    });
  });

  await page.goto('/advisor/graduation-plans', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('button', { name: 'Regenerate draft' })).toBeVisible();
  await page.getByRole('button', { name: 'Generate plan', exact: true }).click();
  await expect.poll(() => generationTarget).toContain('/graduation-plans/student-two/generate');
  await expect(page.getByText('Graduation plan generated as a private draft.')).toBeVisible();

  await page.getByRole('button', { name: 'Edit draft' }).first().click();
  const prerequisiteTerm = page.getByLabel('Planned term for CSEN 101 — Intro');
  const dependentTerm = page.getByLabel('Planned term for CSEN 201 — Advanced');
  await expect(prerequisiteTerm.locator('option[value="2027/2028:Winter"]')).toBeDisabled();
  await expect(dependentTerm.locator('option[value="2026/2027:Spring"]')).toBeDisabled();

  await dependentTerm.selectOption('2027/2028:Spring');
  await expect(prerequisiteTerm.locator('option[value="2027/2028:Winter"]')).toBeEnabled();
  await prerequisiteTerm.selectOption('2027/2028:Winter');
  await page.getByRole('button', { name: 'Save draft changes' }).click();
  await expect(page.getByText('Graduation-plan draft updated.')).toBeVisible();
  expect(savedAssignments).toEqual([
    { courseCode: 'CSEN 101', termKey: '2027/2028:Winter' },
    { courseCode: 'CSEN 201', termKey: '2027/2028:Spring' },
  ]);
  await page.getByRole('button', { name: 'Submit final plan' }).first().click();
  await page.getByRole('button', { name: 'Submit plan', exact: true }).click();
  await expect(page.getByText('This plan is read-only while awaiting the Coordinator’s decision.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit final plan' })).toHaveCount(1);

  for (const width of [375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(width);
  }
});

test('allows an Advisor to assign a rejected exit-exam course to a valid term', async ({ page }) => {
  const entry = {
    student: student('student-rejected-exam', 'Mia Student', '70-00003'),
    plan: {
      status: 'Draft',
      generatedAt: '2026-11-14T00:00:00.000Z',
      remainingCourseCount: 2,
      totalCreditHours: 4,
      terms: [{
        name: 'Summer',
        academicYear: '2027/2028',
        creditHourLimit: 6,
        approvedExtraHours: 0,
        creditHours: 4,
        courses: [{
          code: 'CSEN 101',
          name: 'Intro',
          creditHours: 4,
          prerequisites: [],
          offeringSeasons: ['Summer'],
        }],
      }, {
        name: 'Winter',
        academicYear: '2028/2029',
        creditHourLimit: 6,
        approvedExtraHours: 0,
        creditHours: 0,
        courses: [],
      }],
      unassignedCourses: [{
        code: 'CSEN 301',
        name: 'Algorithms',
        reason: 'No room remained in the original terms.',
        creditHours: 2,
        prerequisites: [],
        offeringSeasons: ['Winter'],
      }],
    },
    failedCourses: [{ code: 'CSEN 301', name: 'Algorithms' }],
    exitExamRequest: {
      courseCode: 'CSEN 301',
      reason: 'The available term was full.',
      status: 'Rejected',
      responseNote: 'Place the course in the upcoming Winter term.',
    },
  };
  let savedAssignments;

  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ role: 'Advisor', fullName: 'Test Advisor' }));
    localStorage.setItem('token', 'fixture');
  });
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/graduation-plans/mine')) {
      return route.fulfill({ json: { students: [entry] } });
    }
    if (url.pathname.endsWith(`/graduation-plans/${entry.student.id}`) && route.request().method() === 'PUT') {
      savedAssignments = route.request().postDataJSON().assignments;
      return route.fulfill({ json: { message: 'Graduation plan updated.', plan: entry.plan } });
    }
    return route.fulfill({
      json: url.pathname.endsWith('/unread-count') ? { count: 0 } : null,
    });
  });

  await page.goto('/advisor/graduation-plans', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Coordinator response: Place the course in the upcoming Winter term.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Request exit exam' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Edit draft' }).click();
  await page.getByLabel('Planned term for CSEN 301 — Algorithms').selectOption('2028/2029:Winter');
  await page.getByRole('button', { name: 'Save draft changes' }).click();

  await expect(page.getByText('Graduation-plan draft updated.')).toBeVisible();
  expect(savedAssignments).toContainEqual({
    courseCode: 'CSEN 301',
    termKey: '2028/2029:Winter',
  });
  for (const width of [375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(width);
  }
});
