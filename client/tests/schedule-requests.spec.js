import { test, expect } from '@playwright/test';
const slot = { id: 'slot-1', type: 'Lecture', groupNumber: 1, day: 'Sunday', startTime: '08:15', endTime: '09:45', room: 'H1' };
const course = { code: 'CSEN 301', name: 'Software Engineering', schedule: { lecture: [slot], tutorial: [], lab: [] } };
async function setup(page, role, handler) {
  await page.addInitScript((role) => { localStorage.setItem('user', JSON.stringify({ role, fullName: 'Demo Student' })); localStorage.setItem('token', 'fixture-token'); }, role);
  await page.route('**/api/**', async (route) => {
    const path = new URL(route.request().url()).pathname;
    const payload = handler(path, route.request());
    await route.fulfill({ json: payload ?? (path.includes('unread-count') ? { count: 0 } : path.includes('advising-reminders') ? null : []) });
  });
}
test('35–39 student selects multiple groups, submits, views anonymous request and completes with confirmation', async ({ page }) => {
  let submitted, completed = false;
  await setup(page, 'Normal Student', (path, req) => {
    if (path.endsWith('/eligible')) return { term: { swapDeadline: '2027-12-31' }, current: { groupName: 'Group 1', courses: [course] }, canSubmit: true, groups: [{ id: 'g2', name: 'Group 2' }, { id: 'g3', name: 'Group 3' }] };
    if (path.endsWith('/requests')) return { requests: completed ? [] : [{ id: 'r2', sourceGroupName: 'Group 2', desiredGroups: [{ name: 'Group 1' }], courses: [course] }] };
    if (path.endsWith('/history')) return { requests: submitted ? [{ id: 'r1', sourceGroupName: 'Group 1', desiredGroups: ['Group 2', 'Group 3'], status: 'Open', canWithdraw: true, createdAt: '2026-11-12' }] : [] };
    if (req.method() === 'POST') { submitted = req.postDataJSON(); return { message: 'Swap request opened.' }; }
    if (path.endsWith('/complete')) { completed = true; return { message: 'Both complete schedules were exchanged successfully.' }; }
  });
  await page.goto('/normal-student/swap');
  // The repository route is /swap-schedule; use its configured path if redirected.
  if (!await page.getByRole('heading', { name: 'Swap schedule', exact: true }).count()) await page.goto('/normal-student/swap-schedule');
  await expect(page.getByRole('heading', { name: 'Swap schedule', exact: true })).toBeVisible();
  await page.getByLabel('Group 2', { exact: true }).check(); await page.getByLabel('Group 3', { exact: true }).check();
  await page.getByRole('button', { name: 'Submit swap request' }).click();
  await expect(page.getByText('You already have an open request. Withdraw it before submitting another.')).toBeVisible();
  expect(submitted.desiredGroupIds).toEqual(['g2', 'g3']);
  await page.getByRole('button', { name: 'Complete this exchange' }).click();
  await expect(page.getByRole('dialog')).toBeVisible(); await page.getByRole('button', { name: 'Complete exchange', exact: true }).click();
  await expect(page.getByText('Both complete schedules were exchanged successfully.')).toBeVisible();
});
const option = { id: 'slot-2', type: 'Lecture', groupNumber: 2, day: 'Monday', startTime: '10:00', endTime: '11:30', room: 'B2', remainingSeats: 3 };
const scheduleMe = { student: { fullName: 'Demo Student', scheduleStatus: 'Ready for Student Review' }, term: { name: 'Winter', academicYear: '2026/2027' }, courses: [course],
  review: { version: '2026-11-13T12:00:00.000Z', canConfirm: true, reviewedAt: null, pendingRequests: false } };
test('40–42 student picks a session on the schedule, sees the groups that fit, sends one and withdraws', async ({ page }) => {
  let submitted, withdrawn = false;
  await setup(page, 'Advising Student', (path, req) => {
    if (path.endsWith('/schedules/me')) return scheduleMe;
    if (path.endsWith('/slot-change-context')) return { canRequest: true, status: 'Ready for Student Review', deadline: '2027-12-31',
      courses: [{ code: course.code, name: course.name, slots: [{ ...slot, pendingRequest: Boolean(submitted) && !withdrawn, options: [option] }] }] };
    if (req.method() === 'POST') { submitted = req.postDataJSON(); return { message: 'Slot-change request submitted.' }; }
    if (path.endsWith('/withdraw')) { withdrawn = true; return { message: 'Slot-change request withdrawn.' }; }
    if (path.endsWith('/slot-change-requests')) return { requests: submitted ? [{ _id: 'r1', courseCode: course.code, slotType: 'Lecture', status: withdrawn ? 'Withdrawn' : 'Pending', submittedAt: '2026-11-12' }] : [], advisors: [] };
    return {};
  });
  await page.goto('/advising-student/schedule');
  const choice = page.getByRole('button', { name: /^Request CSEN 301 Lecture group 2, Monday 10:00–11:30/ });
  await page.getByRole('button', { name: 'Request a slot change', exact: true }).click();
  await expect(page.getByText('Select the session you want to change.', { exact: true })).toBeVisible();
  await expect(choice).toHaveCount(0);
  const current = page.getByRole('button', { name: 'Change CSEN 301 Lecture group 1, Sunday 08:15–09:45', exact: true });
  await current.click(); await expect(current).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText(/1 other group fits your timetable/)).toBeVisible();
  await choice.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Request CSEN 301 lecture group 2?' })).toBeVisible();
  await dialog.getByLabel('Note for your advisor (optional)').fill('Prefer Monday');
  await dialog.getByRole('button', { name: 'Send request', exact: true }).click();
  await expect(page.getByText('Slot-change request submitted.', { exact: true })).toBeVisible();
  expect(submitted).toEqual({ courseCode: course.code, currentSlotId: 'slot-1', requestedSlotId: 'slot-2', preferenceNote: 'Prefer Monday' });
  await expect(choice).toHaveCount(0);
  await page.getByRole('button', { name: 'Request a slot change', exact: true }).click();
  await expect(page.getByRole('button', { name: /a change is already requested$/ })).toBeDisabled();
  await page.goto('/advising-student/slot-changes');
  await page.getByRole('button', { name: 'Withdraw', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Withdraw request', exact: true }).click();
  await expect(page.getByText('Withdrawn', { exact: true })).toBeVisible();
});
test('43–48 staff filters, opens details, compares seats/clashes and approves exact slot', async ({ page }) => {
  let decision, listUrl;
  const row = { _id: 'r1', courseCode: course.code, slotType: 'Lecture', status: 'Pending', submittedAt: '2026-11-12', student: { fullName: 'Dina', studentId: '55-12345' }, advisor: { fullName: 'Advisor' } };
  await setup(page, 'Advisor', (path, req) => {
    if (path.endsWith('/decision')) { decision = req.postDataJSON(); return { message: 'Slot-change request approved.' }; }
    if (path.endsWith('/r1')) return { request: { ...row, currentSlotSnapshot: slot, reason: 'Prefer Tuesday' }, student: row.student,
      alternatives: [{ ...slot, id: 'slot-2', groupNumber: 2, remainingSeats: 1, clashes: [], available: true }, { ...slot, id: 'slot-3', groupNumber: 3, remainingSeats: 0, clashes: ['MATH 301'], available: false }] };
    if (path.endsWith('/slot-change-requests')) { listUrl = req.url(); return { requests: [row], advisors: [{ id: 'a1', name: 'Advisor' }] }; }
  });
  await page.goto('/advisor/slot-changes'); await page.getByRole('button', { name: 'Student ID, name or course code' }).click(); await page.getByRole('searchbox', { name: 'Student ID, name or course code', exact: true }).fill('Dina');
  await page.getByRole('button', { name: /^Filters/ }).click(); await page.getByLabel('Status', { exact: true }).selectOption('Pending');
  await page.getByRole('button', { name: 'Apply filters' }).click(); await expect.poll(() => listUrl).toContain('search=Dina');
  await page.getByRole('button', { name: 'Details', exact: true }).click(); await expect(page.getByText('1 seats remaining. No timetable clashes.')).toBeVisible();
  await expect(page.getByRole('radio').nth(1)).toBeDisabled(); await page.getByRole('radio').first().check();
  await page.getByLabel('Response note (optional)').fill('Approved'); await page.getByRole('button', { name: 'Approve replacement' }).click();
  await expect(page.getByText('Slot-change request approved.')).toBeVisible(); expect(decision).toEqual({ decision: 'Approved', replacementSlotId: 'slot-2', responseNote: 'Approved' });
});

test('40 preferences links to slot-change requests, which point to My schedule', async ({ page }) => {
  await setup(page, 'Advising Student', (path) => {
    if (path.endsWith('/preferences/me')) return { deadline: { open: true } };
    if (path.endsWith('/slot-change-context')) return { canRequest: true, status: 'Ready for Student Review', deadline: '2027-12-31', courses: [{ code: course.code, slots: [{ ...slot, options: [] }] }] };
    if (path.endsWith('/slot-change-requests')) return { requests: [], advisors: [] };
  });
  await page.goto('/advising-student/preferences');
  await expect(page.getByLabel('Target group', { exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'Request a slot change', exact: true }).click();
  await expect(page.getByRole('main').getByRole('link', { name: 'My schedule', exact: true })).toHaveAttribute('href', '/advising-student/schedule');
  await expect(page.getByRole('button', { name: 'Submit request', exact: true })).toHaveCount(0);
});

test('40 an empty note is sent as empty, and a session with no open group says so', async ({ page }) => {
  let submitted;
  const lab = { id: 'slot-9', type: 'Lab', groupNumber: 4, day: 'Tuesday', startTime: '13:45', endTime: '15:15', room: 'L1' };
  const twoSessions = { ...course, schedule: { lecture: [slot], tutorial: [], lab: [lab] } };
  await setup(page, 'Advising Student', (path, req) => {
    if (path.endsWith('/schedules/me')) return { ...scheduleMe, courses: [twoSessions] };
    if (path.endsWith('/slot-change-context')) return { canRequest: true, deadline: '2027-12-31',
      courses: [{ code: course.code, slots: [{ ...slot, options: [option] }, { ...lab, options: [] }] }] };
    if (req.method() === 'POST') { submitted = req.postDataJSON(); return { message: 'Slot-change request submitted.' }; }
    return {};
  });
  await page.goto('/advising-student/schedule');
  await page.getByRole('button', { name: 'Request a slot change', exact: true }).click();
  await page.getByRole('button', { name: 'Change CSEN 301 Lab group 4, Tuesday 13:45–15:15', exact: true }).click();
  await expect(page.getByText('No other lab group of CSEN 301 has seats and fits your timetable. Select another session or cancel.', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Change CSEN 301 Lecture group 1, Sunday 08:15–09:45', exact: true }).click();
  await page.getByRole('button', { name: /^Request CSEN 301 Lecture group 2/ }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Send request', exact: true }).click();
  await expect(page.getByText('Slot-change request submitted.', { exact: true })).toBeVisible();
  expect(submitted).toEqual({ courseCode: course.code, currentSlotId: 'slot-1', requestedSlotId: 'slot-2', preferenceNote: '' });
});

test('47 staff see the session the student requested, already chosen', async ({ page }) => {
  let decision;
  const row = { _id: 'r1', courseCode: course.code, slotType: 'Lecture', status: 'Pending', submittedAt: '2026-11-12', student: { fullName: 'Dina', studentId: '55-12345' }, advisor: { fullName: 'Advisor' } };
  await setup(page, 'Advisor', (path, req) => {
    if (path.endsWith('/decision')) { decision = req.postDataJSON(); return { message: 'Slot-change request approved.' }; }
    if (path.endsWith('/r1')) return { request: { ...row, currentSlotSnapshot: slot, requestedSlot: 'slot-2', requestedSlotSnapshot: { ...option, id: undefined } }, student: row.student,
      alternatives: [{ ...option, remainingSeats: 3, clashes: [], available: true }] };
    if (path.endsWith('/slot-change-requests')) return { requests: [row], advisors: [] };
  });
  await page.goto('/advisor/slot-changes');
  await page.getByRole('button', { name: 'Details', exact: true }).click();
  await expect(page.getByText('Lecture · Group 2 · Monday 10:00–11:30 · B2', { exact: false }).first()).toBeVisible();
  await expect(page.getByRole('group', { name: 'Session the student requested' })).toBeVisible();
  await expect(page.getByRole('radio')).toBeChecked();
  await page.getByRole('button', { name: 'Approve replacement' }).click();
  await expect(page.getByText('Slot-change request approved.')).toBeVisible();
  expect(decision).toEqual({ decision: 'Approved', replacementSlotId: 'slot-2', responseNote: '' });
});

test('40 unavailable schedules explain why submission is blocked', async ({ page }) => {
  await setup(page, 'Advising Student', (path) => {
    if (path.endsWith('/slot-change-context')) return { canRequest: false, unavailableReason: 'The advising deadline has passed', courses: [] };
    if (path.endsWith('/slot-change-requests')) return { requests: [], advisors: [] };
  });
  await page.goto('/advising-student/slot-changes');
  await expect(page.getByText('The advising deadline has passed', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit request', exact: true })).toHaveCount(0);
});
