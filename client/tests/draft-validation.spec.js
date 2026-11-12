import { test, expect } from '@playwright/test';

const messages = ['Include mandatory course CSEN 301.', 'Assign a lab slot for CSEN 501.', 'CSEN 501 requires CSEN 101.',
  'CSEN 501 needs a published offering.', 'Lecture and lab overlap on Sunday.', 'Lecture group 1 exceeds capacity.', 'Selected hours exceed the approved limit.'];
const response = (valid, ready = false) => ({
  student: { fullName: 'Test Student', studentId: '70-00001', major: 'CS', currentSemester: 5 },
  term: { id: 'term', name: 'Winter', academicYear: '2026/2027' }, terms: [], mandatoryCourses: [], eligibleCourses: [],
  draft: { status: ready ? 'Ready for Student Review' : 'Draft', editable: !ready, termLocked: true, mandatorySelected: true, courses: [], outstanding: [], note: '' },
  hours: { selected: 6, allowance: 23, approvedExtraHours: 0, extraHoursUsed: 0, remaining: 17, mandatoryHours: 0 },
  validation: { valid, issues: valid ? [] : messages.map((message, i) => ({ code: `ISSUE_${i}`, message })) },
});

for (const [role, base] of [['Advisor', 'advisor'], ['Coordinator', 'coordinator']]) {
  test(`79/80 ${role} sees all issues, refreshes validation and marks ready`, async ({ page }) => {
    let valid = false, ready = false;
    await page.addInitScript((role) => { localStorage.setItem('user', JSON.stringify({ role, fullName: 'Staff' })); localStorage.setItem('token', 'fixture'); }, role);
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/draft-schedule/ready')) { ready = true; return route.fulfill({ json: { ...response(true, true), message: 'Schedule is Ready for Student Review.' } }); }
      if (path.endsWith('/draft-schedule')) return route.fulfill({ json: response(valid, ready) });
      return route.fulfill({ json: path.includes('unread-count') ? { count: 0 } : null });
    });
    await page.goto(`/${base}/students/student/draft-schedule`);
    for (const message of messages) await expect(page.getByText(message, { exact: true })).toBeVisible();
    const send = page.getByRole('button', { name: 'Mark Ready for Student Review', exact: true });
    await expect(send).toBeDisabled();
    valid = true;
    await page.getByRole('button', { name: 'Refresh validation' }).click();
    await expect(page.getByText('No blocking validation issues.', { exact: true })).toBeVisible();
    await expect(send).toBeEnabled();
    await send.click();
    await expect(page.getByText('Schedule is Ready for Student Review.', { exact: true })).toBeVisible();
    await expect(send).toBeDisabled();
    await expect(page.getByRole('button', { name: 'Save draft', exact: true })).toBeDisabled();
  });
}

test('80 displays new server validation issues when a ready action is rejected', async ({ page }) => {
  await page.addInitScript(() => { localStorage.setItem('user', JSON.stringify({ role: 'Advisor', fullName: 'Staff' })); localStorage.setItem('token', 'fixture'); });
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/ready')) return route.fulfill({ status: 409, json: { message: 'Resolve all validation issues before sending the schedule for review.', validation: response(false).validation } });
    return route.fulfill({ json: path.endsWith('/draft-schedule') ? response(true) : path.includes('unread-count') ? { count: 0 } : null });
  });
  await page.goto('/advisor/students/student/draft-schedule');
  await page.getByRole('button', { name: 'Mark Ready for Student Review' }).click();
  for (const message of messages) await expect(page.getByText(message, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mark Ready for Student Review' })).toBeDisabled();
});
