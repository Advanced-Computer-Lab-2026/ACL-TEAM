import { test, expect } from '@playwright/test';

test('Coordinator reviews an exit-exam request with a response note', async ({ page }) => {
  const studentId = 'student-exam';
  const requestId = 'request-exam';
  const request = {
    _id: requestId,
    student: { _id: studentId, fullName: 'Ada Student', studentId: '70-00001' },
    advisor: { fullName: 'Alex Advisor' },
    courseCode: 'CSEN 201',
    reason: 'No valid placement remains in the generated draft terms.',
    status: 'Pending',
    responseNote: '',
  };
  const data = {
    students: [{
      _id: studentId,
      fullName: 'Ada Student',
      studentId: '70-00001',
      email: 'ada@example.com',
      studentType: 'Advising Student',
      advisor: { _id: 'advisor-1', fullName: 'Alex Advisor' },
      workflowStatus: 'Awaiting Coordinator decision',
      blockingStep: 'Exit-exam request needs review',
      complete: false,
      needsAction: true,
      pendingCount: 1,
      requests: [{
        type: 'exit_exam',
        label: 'Exit-exam request',
        status: 'Pending',
        pending: true,
        description: 'CSEN 201 · No valid placement remains in the generated draft terms.',
        reference: requestId,
      }],
    }],
    exitExamRequests: [request],
    requestTypes: { exit_exam: 'Exit-exam request' },
    summary: { students: 1, needsAction: 1, pendingRequests: 1, completed: 0 },
  };
  const decisions = [];

  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ role: 'Coordinator', fullName: 'Test Coordinator' }));
    localStorage.setItem('token', 'fixture');
  });
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/pending-work')) {
      return route.fulfill({ json: data });
    }
    if (url.pathname.endsWith(`/graduation-plans/${studentId}`) && route.request().method() === 'PATCH') {
      const decision = route.request().postDataJSON().exitExamRequestDecision;
      decisions.push(decision);
      request.status = decision.status;
      request.responseNote = decision.responseNote;
      return route.fulfill({ json: { message: `Exit-exam request ${decision.status.toLowerCase()}.`, request } });
    }
    return route.fulfill({ json: url.pathname.endsWith('/unread-count') ? { count: 0 } : null });
  });

  await page.goto('/coordinator/pending-work', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Details for Ada Student' }).click();
  const responseNote = page.getByLabel('Response note for CSEN 201');
  await expect(page.getByRole('button', { name: 'Approve request' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Reject request' })).toBeDisabled();
  await responseNote.fill('Approved after verifying the course placement constraints.');
  await page.getByRole('button', { name: 'Approve request' }).click();

  await expect(page.getByText('Exit-exam request approved.')).toBeVisible();
  await expect(page.getByText('Approved', { exact: true })).toBeVisible();
  expect(decisions[0]).toEqual({
    requestId,
    status: 'Approved',
    responseNote: 'Approved after verifying the course placement constraints.',
  });

  request.status = 'Pending';
  request.responseNote = '';
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Details for Ada Student' }).click();
  await page.getByLabel('Response note for CSEN 201').fill(
    'Reject and schedule the course in the upcoming Winter term.'
  );
  await page.getByRole('button', { name: 'Reject request' }).click();
  await expect(page.getByText('Exit-exam request rejected.')).toBeVisible();
  await expect(page.getByText('Rejected', { exact: true })).toBeVisible();
  expect(decisions[1]).toEqual({
    requestId,
    status: 'Rejected',
    responseNote: 'Reject and schedule the course in the upcoming Winter term.',
  });

  for (const width of [375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(width);
  }
});

test('Advisor submits an exit-exam request for the sole unassigned failed course', async ({ page }) => {
  const student = {
    id: 'student-advisor',
    fullName: 'Ben Student',
    studentId: '70-00002',
    role: 'Advising Student',
  };
  const entry = {
    student,
    plan: {
      status: 'Draft',
      generatedAt: '2026-11-14T00:00:00.000Z',
      remainingCourseCount: 1,
      totalCreditHours: 0,
      terms: [],
      unassignedCourses: [{
        code: 'CSEN 301',
        name: 'Algorithms',
        reason: 'No valid placement remains in the generated draft terms.',
      }],
    },
    failedCourses: [{ code: 'CSEN 301', name: 'Algorithms' }],
  };
  let submittedRequest;

  await page.addInitScript(() => {
    localStorage.setItem('user', JSON.stringify({ role: 'Advisor', fullName: 'Test Advisor' }));
    localStorage.setItem('token', 'fixture');
  });
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith('/graduation-plans/mine')) {
      return route.fulfill({ json: { students: [entry] } });
    }
    if (url.pathname.endsWith(`/graduation-plans/${student.id}/exit-exam`) && route.request().method() === 'POST') {
      submittedRequest = route.request().postDataJSON();
      entry.exitExamRequest = {
        courseCode: submittedRequest.courseCode,
        reason: submittedRequest.reason,
        status: 'Pending',
        responseNote: '',
      };
      return route.fulfill({ status: 201, json: { message: 'Exit-exam request submitted to the Coordinator.' } });
    }
    return route.fulfill({ json: url.pathname.endsWith('/unread-count') ? { count: 0 } : null });
  });

  await page.goto('/advisor/students/student-advisor/graduation-plan', { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Why CSEN 301 cannot be placed in the draft plan').fill(
    'The course is not offered in any term remaining in the generated plan.'
  );
  await page.getByRole('button', { name: 'Request exit exam' }).click();

  await expect(page.getByText('Exit-exam request sent to the Coordinator.')).toBeVisible();
  await expect(page.getByText('Exit-exam request for CSEN 301: Pending.')).toBeVisible();
  expect(submittedRequest).toEqual({
    action: 'request',
    courseCode: 'CSEN 301',
    reason: 'The course is not offered in any term remaining in the generated plan.',
  });
});
