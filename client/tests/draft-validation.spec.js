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
    await page.goto(`/${base}/students/student/draft-schedule`, { waitUntil: 'domcontentloaded' });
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
  await page.goto('/advisor/students/student/draft-schedule', { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: 'Mark Ready for Student Review' }).click();
  for (const message of messages) await expect(page.getByText(message, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Mark Ready for Student Review' })).toBeDisabled();
});

for (const [role, base] of [['Advisor', 'advisor'], ['Coordinator', 'coordinator']]) {
  test(`81 ${role} sees processing blockers and finalizes after resolving them`, async ({ page }) => {
    let blocked = true, processed = false, submitted;
    await page.addInitScript((role) => { localStorage.setItem('user', JSON.stringify({ role, fullName: 'Staff' })); localStorage.setItem('token', 'fixture'); }, role);
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/schedule-lifecycle')) {
        submitted = route.request().postDataJSON(); processed = true;
        return route.fulfill({ json: { message: 'Schedule processed. The student can view and download the final schedule.' } });
      }
      if (path.endsWith('/draft-schedule')) {
        const data = response(true, true);
        if (processed) data.draft.status = 'Processed';
        data.processing = { canProcess: !blocked && !processed, issues: blocked ? [{ code: 'PENDING_SLOT_CHANGES', message: 'Resolve pending slot-change requests before processing.' }] : [] };
        return route.fulfill({ json: data });
      }
      return route.fulfill({ json: path.includes('unread-count') ? { count: 0 } : null });
    });
    await page.goto(`/${base}/students/student/draft-schedule`, { waitUntil: 'domcontentloaded' });
    const process = page.getByRole('button', { name: 'Process schedule', exact: true });
    await expect(process).toBeDisabled();
    await expect(page.getByText('Resolve pending slot-change requests before processing.', { exact: true })).toBeVisible();
    blocked = false;
    await page.getByRole('button', { name: 'Refresh validation' }).click();
    await expect(process).toBeEnabled();
    await process.click();
    await expect(page.getByText('This schedule is finalized. The student can view and download it.', { exact: true })).toBeVisible();
    expect(submitted).toEqual({ action: 'processed' });
    await expect(process).toHaveCount(0);
  });
}

for (const [role, base] of [['Advisor', 'advisor'], ['Coordinator', 'coordinator']]) {
  test(`82 ${role} must enter a reason to reopen the processed schedule as Draft`, async ({ page }) => {
    let reopened = false, submitted;
    await page.addInitScript((role) => { localStorage.setItem('user', JSON.stringify({ role, fullName: 'Staff' })); localStorage.setItem('token', 'fixture'); }, role);
    await page.route('**/api/**', async (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/schedule-lifecycle')) {
        submitted = route.request().postDataJSON(); reopened = true;
        return route.fulfill({ json: { message: 'Schedule reopened as Draft.' } });
      }
      if (path.endsWith('/draft-schedule')) {
        const data = response(true);
        data.draft.status = reopened ? 'Draft' : 'Processed'; data.draft.editable = reopened;
        data.draft.reviewRequiredAfterReopen = reopened;
        data.draft.reopeningReason = reopened ? submitted.reason : '';
        data.processing = { canProcess: false, issues: reopened ? [{ code: 'REVIEW_REQUIRED_AFTER_REOPEN', message: 'Mark the revised schedule ready before processing again.' }] : [] };
        return route.fulfill({ json: data });
      }
      return route.fulfill({ json: path.includes('unread-count') ? { count: 0 } : null });
    });
    await page.goto(`/${base}/students/student/draft-schedule`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Reopen schedule', exact: true }).click();
    const dialog = page.getByRole('dialog', { name: 'Reopen schedule' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Confirm reopening' })).toBeDisabled();
    await page.getByLabel('Reopening reason', { exact: true }).fill('   ');
    await expect(dialog.getByRole('button', { name: 'Confirm reopening' })).toBeDisabled();
    await page.getByLabel('Reopening reason', { exact: true }).fill('Correct lab assignment');
    await dialog.getByRole('button', { name: 'Confirm reopening' }).click();
    await expect(dialog).not.toBeVisible();
    expect(submitted).toEqual({ action: 'reopened', reason: 'Correct lab assignment' });
    await expect(page.getByText('Correct lab assignment', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Save draft', exact: true })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Process schedule', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Mark Ready for Student Review', exact: true })).toBeEnabled();
  });
}

test('draft group selections must be saved before ready, and processing stays hidden while building', async ({ page }) => {
  let saved = false, received;
  const slot = { id: 'slot1', type: 'Lecture', groupNumber: 1, day: 'Sunday', startTime: '08:15', endTime: '09:45', room: 'A', remainingCapacity: 2 };
  const data = () => {
    const result = response(saved);
    result.draft.courses = [{ courseCode: 'CSEN 501', courseName: 'Software', category: 'core', creditHours: 6, assignedSlots: saved ? ['slot1'] : [], slots: [slot] }];
    result.validation = { valid: saved, issues: saved ? [] : [{ code: 'MISSING_REQUIRED_SLOT', message: 'Assign a lecture slot for CSEN 501.' }],
      warnings: [{ code: 'MANDATORY_NOT_OFFERED', courseCode: 'CSEN 302', message: 'CSEN 302 is unavailable this term and remains outstanding.' }] };
    return result;
  };
  await page.addInitScript(() => { localStorage.setItem('user', JSON.stringify({ role: 'Advisor', fullName: 'Staff' })); localStorage.setItem('token', 'fixture'); });
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/slots')) { received = route.request().postDataJSON(); saved = true; return route.fulfill({ json: { ...data(), message: 'Slot assignments saved and seats reserved.' } }); }
    return route.fulfill({ json: path.endsWith('/draft-schedule') ? data() : path.includes('unread-count') ? { count: 0 } : null });
  });
  await page.goto('/advisor/students/student/draft-schedule', { waitUntil: 'domcontentloaded' });
  const ready = page.getByRole('button', { name: 'Mark Ready for Student Review' });
  await expect(ready).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Process schedule', exact: true })).toHaveCount(0);
  await page.getByLabel('CSEN 501 Lecture group', { exact: true }).selectOption('1');
  await expect(ready).toBeDisabled();
  await expect(page.getByText('These group selections have not been saved.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Save slot assignments' }).click();
  await expect(ready).toBeEnabled();
  expect(received).toEqual({ assignments: [{ courseCode: 'CSEN 501', slotIds: ['slot1'] }] });
  await expect(page.getByText('CSEN 302 is unavailable this term and remains outstanding.', { exact: true })).toBeVisible();
});

test('student can request a change from My schedule or explicitly confirm the current timetable', async ({ page }) => {
  let confirmed = false, received;
  await page.addInitScript(() => { localStorage.setItem('user', JSON.stringify({ role: 'Advising Student', fullName: 'Student' })); localStorage.setItem('token', 'fixture'); });
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/confirm-review')) { confirmed = true; received = route.request().postDataJSON(); return route.fulfill({ json: { message: 'Review confirmed.' } }); }
    if (path.endsWith('/schedules/me')) return route.fulfill({ json: {
      student: { fullName: 'Student', scheduleStatus: 'Ready for Student Review' }, term: { name: 'Winter', academicYear: '2026/2027' }, courses: [],
      review: { version: '2026-11-13T12:00:00.000Z', canConfirm: !confirmed, reviewedAt: confirmed ? '2026-11-13T12:01:00.000Z' : null, pendingRequests: false },
    } });
    return route.fulfill({ json: path.includes('unread-count') ? { count: 0 } : {} });
  });
  await page.goto('/advising-student/schedule', { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('link', { name: 'Request a slot change', exact: true })).toHaveAttribute('href', '/advising-student/slot-changes');
  await page.getByRole('button', { name: 'Confirm I have reviewed this schedule', exact: true }).click();
  await expect(page.getByText('You have confirmed this schedule.', { exact: false })).toBeVisible();
  expect(received).toEqual({ reviewVersion: '2026-11-13T12:00:00.000Z' });
  await expect(page.getByRole('button', { name: 'Confirm I have reviewed this schedule', exact: true })).toHaveCount(0);
});
