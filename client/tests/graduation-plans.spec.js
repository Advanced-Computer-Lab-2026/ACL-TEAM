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

// What the API does with a saved draft: each course moves to its chosen term, or to unassigned.
const applyAssignments = (plan, assignments) => {
  const courses = [...plan.terms.flatMap((term) => term.courses), ...(plan.unassignedCourses || [])];
  const termOf = Object.fromEntries(assignments.map((item) => [item.courseCode, item.termKey]));
  for (const term of plan.terms) {
    term.courses = courses.filter((course) => termOf[course.code] === `${term.academicYear}:${term.name}`);
    term.creditHours = term.courses.reduce((total, course) => total + course.creditHours, 0);
  }
  plan.unassignedCourses = courses.filter((course) => !termOf[course.code]);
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

test('creates plans per student and edits drafts without violating prerequisite order', async ({ page }) => {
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
      if (body.assignments) {
        savedAssignments = body.assignments;
        applyAssignments(entries[0].plan, body.assignments);
      }
      if (body.status === 'Submitted') entries[0].plan.status = 'Submitted';
      return route.fulfill({ json: { message: 'Graduation plan updated.', plan: entries[0].plan } });
    }
    return route.fulfill({
      json: path.endsWith('/unread-count') ? { count: 0 } : null,
    });
  });

  await page.goto('/advisor/graduation-plans', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('link', { name: 'Open the graduation plan for Ben Student' })).toHaveAttribute('href', '/advisor/students/student-two/graduation-plan');

  await page.goto('/advisor/students/student-two/graduation-plan', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Create plan', exact: true }).click();
  await expect.poll(() => generationTarget).toContain('/graduation-plans/student-two/generate');
  await expect(page.getByText('Graduation plan created as a private draft.')).toBeVisible();

  await page.goto('/advisor/students/student-one/graduation-plan', { waitUntil: 'domcontentloaded' });
  const prerequisiteLater = page.getByRole('radio', { name: 'CSEN 101 in Winter 2027/2028' });
  await expect(page.getByRole('radio', { name: 'CSEN 101 in Spring 2026/2027' })).toBeChecked();
  await expect(prerequisiteLater).toBeDisabled();
  await expect(page.getByRole('radio', { name: 'CSEN 201 in Spring 2026/2027' })).toBeDisabled();
  await expect(page.getByText('Needs CSEN 101 first')).toBeVisible();

  // No edit mode: each choice saves straight away.
  await page.getByRole('radio', { name: 'CSEN 201 in Spring 2027/2028' }).check();
  await expect(page.getByText('Graduation-plan draft updated.').first()).toBeVisible();
  await expect(prerequisiteLater).toBeEnabled();
  await prerequisiteLater.check();
  await expect.poll(() => [...(savedAssignments || [])].sort((a, b) => a.courseCode.localeCompare(b.courseCode))).toEqual([
    { courseCode: 'CSEN 101', termKey: '2027/2028:Winter' },
    { courseCode: 'CSEN 201', termKey: '2027/2028:Spring' },
  ]);
  await expect(page.getByText('Every course is placed')).toBeVisible();
  await expect(prerequisiteLater).toBeChecked();
  await page.getByRole('button', { name: 'Submit final plan' }).click();
  await page.getByRole('button', { name: 'Submit plan', exact: true }).click();
  await expect(page.getByText('This plan is read-only while awaiting the Coordinator’s decision.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit final plan' })).toHaveCount(0);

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
  let refuseNextSave = true;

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
      if (refuseNextSave) {
        refuseNextSave = false;
        return route.fulfill({ status: 400, json: { message: 'CSEN 301 cannot be placed in Winter 2028/2029.' } });
      }
      savedAssignments = route.request().postDataJSON().assignments;
      applyAssignments(entry.plan, savedAssignments);
      return route.fulfill({ json: { message: 'Graduation plan updated.', plan: entry.plan } });
    }
    return route.fulfill({
      json: url.pathname.endsWith('/unread-count') ? { count: 0 } : null,
    });
  });

  await page.goto('/advisor/students/student-rejected-exam/graduation-plan', { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Coordinator response: Place the course in the upcoming Winter term.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Request exit exam' })).toHaveCount(0);
  const winter = page.getByRole('radio', { name: 'CSEN 301 in Winter 2028/2029' });
  await expect(page.getByRole('radio', { name: 'CSEN 301 not placed' })).toBeChecked();

  // A save the API refuses puts the course back where it was saved.
  await winter.check();
  await expect(page.getByText('CSEN 301 cannot be placed in Winter 2028/2029.')).toBeVisible();
  await expect(page.getByRole('radio', { name: 'CSEN 301 not placed' })).toBeChecked();
  expect(savedAssignments).toBeUndefined();

  await winter.check();
  await expect(page.getByText('Graduation-plan draft updated.')).toBeVisible();
  await expect(winter).toBeChecked();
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
