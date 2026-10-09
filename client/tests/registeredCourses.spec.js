import { test, expect } from '@playwright/test';

const slot = (groupNumber, day, startTime, endTime, room, instructor) => ({
  groupNumber, day, startTime, endTime, room, instructors: [instructor],
});
const data = {
  totalRegisteredCreditHours: 9,
  courses: [
    {
      registrationId: 'reg-animation', code: 'DMET 702', name: 'Visualization and Animation', creditHours: 5,
      term: { name: 'Winter', academicYear: '2026/2027' },
      schedule: {
        lecture: [slot(1, 'Thursday', '10:00', '11:30', 'H9.11', 'Dr. Lecture')],
        tutorial: [slot(2, 'Sunday', '11:45', '13:15', 'C9.11', 'TA Tutorial')],
        lab: [slot(3, 'Tuesday', '13:30', '15:00', 'Lab9.11', 'TA Lab')],
      },
    },
    {
      registrationId: 'reg-networks', code: 'CSEN 503', name: 'Communication Networks', creditHours: 4,
      term: { name: 'Winter', academicYear: '2026/2027' },
      schedule: {
        lecture: [slot(4, 'Monday', '08:15', '09:45', 'H2.1', 'Dr. Networks')],
        tutorial: [], lab: [],
      },
    },
  ],
};

for (const [role, path] of [['Normal Student', 'normal-student'], ['Advising Student', 'advising-student']]) {
  test(`${role}: selects a registered course and views only its assigned session details`, async ({ page }) => {
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
    await page.addInitScript((role) => {
      localStorage.setItem('user', JSON.stringify({ role, fullName: 'Course Details QA' }));
      localStorage.setItem('token', 'qa-token');
    }, role);
    await page.route('**/api/students/me/registered-courses', (route) => route.fulfill({ json: data }));
    await page.goto(`/${path}/courses`);
    await expect(page.getByRole('heading', { name: 'Registered courses', exact: true })).toBeVisible();
    const courseTable = page.locator('.card').filter({ has: page.getByRole('heading', { name: 'Courses', exact: true }) });
    await expect(courseTable.getByRole('row')).toHaveCount(3);
    await expect(page.getByRole('heading', { name: 'Lecture', exact: true })).toHaveCount(0);

    await courseTable.getByRole('button', { name: 'View details for DMET 702', exact: true }).click();
    await expect(page.getByRole('heading', { name: /DMET 702.*Visualization and Animation/ })).toBeVisible();
    for (const [kind, label] of [['lecture', 'Lecture'], ['tutorial', 'Tutorial'], ['lab', 'Lab']]) {
      const section = page.getByRole('heading', { name: label, exact: true }).locator('..');
      const assigned = data.courses[0].schedule[kind][0];
      for (const heading of ['Group', 'Day', 'Time', 'Room', 'Instructor / TA']) {
        await expect(section.getByRole('columnheader', { name: heading, exact: true })).toBeVisible();
      }
      for (const value of [String(assigned.groupNumber), assigned.day, assigned.room, assigned.instructors[0]]) {
        await expect(section.getByRole('cell', { name: value, exact: true })).toBeVisible();
      }
      await expect(section).toContainText(assigned.startTime);
      await expect(section).toContainText(assigned.endTime);
    }

    await courseTable.getByRole('button', { name: 'View details for CSEN 503', exact: true }).click();
    await expect(page.getByRole('heading', { name: /CSEN 503.*Communication Networks/ })).toBeVisible();
    await expect(page.getByRole('heading', { name: /DMET 702.*Visualization and Animation/ })).toHaveCount(0);
    await expect(page.getByRole('cell', { name: 'H2.1', exact: true })).toBeVisible();
    await expect(page.getByRole('cell', { name: 'Lab9.11', exact: true })).toHaveCount(0);
    await expect(page.getByText('Not assigned.', { exact: true })).toHaveCount(2);
    await courseTable.getByRole('button', { name: 'Hide details for CSEN 503', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Lecture', exact: true })).toHaveCount(0);
    expect(errors).toEqual([]);
  });
}

test('View details expands within a long course list and brings the heading into view', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  const courses = Array.from({ length: 33 }, (_, i) => ({
    ...data.courses[0], registrationId: `reg-${i}`, code: `COURSE ${i + 1}`,
  }));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort());
  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ role: 'Normal Student', fullName: 'Course Details QA' }));
    localStorage.setItem('token', 'qa-token');
  });
  await page.route('**/api/students/me/registered-courses', (route) => route.fulfill({
    json: { courses, totalRegisteredCreditHours: 165 },
  }));
  await page.goto('/normal-student/courses');
  await page.getByRole('button', { name: 'View details for COURSE 1', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Hide details for COURSE 1', exact: true })).toHaveAttribute('aria-expanded', 'true');
  const details = page.getByRole('heading', { name: /COURSE 1.*Visualization and Animation/ });
  await expect(details).toBeVisible();
  await expect(details).toBeInViewport();
  await expect(page.getByRole('cell', { name: 'H9.11', exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});
