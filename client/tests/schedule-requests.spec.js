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
test('40–42 student sends assigned slot and preference, sees response and withdraws', async ({ page }) => {
  let submitted, withdrawn = false;
  await setup(page, 'Advising Student', (path, req) => {
    if (path.endsWith('/slot-change-context')) return { canRequest: true, status: 'Ready for Student Review', deadline: '2027-12-31', courses: [{ code: course.code, name: course.name, slots: [slot] }] };
    if (req.method() === 'POST') { submitted = req.postDataJSON(); return { message: 'Slot-change request submitted.' }; }
    if (path.endsWith('/withdraw')) { withdrawn = true; return { message: 'Slot-change request withdrawn.' }; }
    if (path.endsWith('/slot-change-requests')) return { requests: submitted ? [{ _id: 'r1', courseCode: course.code, slotType: 'Lecture', status: withdrawn ? 'Withdrawn' : 'Pending', submittedAt: '2026-11-12' }] : [], advisors: [] };
  });
  await page.goto('/advising-student/slot-changes'); await page.getByLabel('Assigned course and session').selectOption('CSEN 301|slot-1');
  await page.getByLabel('Preference note (optional)').fill('Prefer Tuesday'); await page.getByRole('button', { name: 'Submit request' }).click();
  await expect(page.getByRole('button', { name: 'Withdraw', exact: true })).toBeVisible();
  expect(submitted).toEqual({ courseCode: course.code, currentSlotId: 'slot-1', preferenceNote: 'Prefer Tuesday' });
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
  await page.goto('/advisor/slot-changes'); await page.getByRole('button', { name: 'Student ID, name or course code' }).click(); await page.getByRole('searchbox', { name: 'Student ID, name or course code', exact: true }).fill('Dina'); await page.getByLabel('Status', { exact: true }).selectOption('Pending');
  await page.getByRole('button', { name: 'Apply filters' }).click(); await expect.poll(() => listUrl).toContain('search=Dina');
  await page.getByRole('button', { name: 'Details', exact: true }).click(); await expect(page.getByText('1 seats remaining. No timetable clashes.')).toBeVisible();
  await expect(page.getByRole('radio').nth(1)).toBeDisabled(); await page.getByRole('radio').first().check();
  await page.getByLabel('Response note (optional)').fill('Approved'); await page.getByRole('button', { name: 'Approve replacement' }).click();
  await expect(page.getByText('Slot-change request approved.')).toBeVisible(); expect(decision).toEqual({ decision: 'Approved', replacementSlotId: 'slot-2', responseNote: 'Approved' });
});

test('40 preferences links to assigned-session requests and permits an empty note', async ({ page }) => {
  let submitted;
  await setup(page, 'Advising Student', (path, req) => {
    if (path.endsWith('/preferences/me')) return { deadline: { open: true } };
    if (path.endsWith('/slot-change-context')) return { canRequest: true, status: 'Ready for Student Review', deadline: '2027-12-31', courses: [{ code: course.code, slots: [slot] }] };
    if (req.method() === 'POST') { submitted = req.postDataJSON(); return { message: 'Slot-change request submitted.' }; }
    if (path.endsWith('/slot-change-requests')) return { requests: [], advisors: [] };
  });
  await page.goto('/advising-student/preferences');
  await expect(page.getByLabel('Target group', { exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'Request a slot change', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Submit request', exact: true })).toBeDisabled();
  await page.getByLabel('Assigned course and session').selectOption('CSEN 301|slot-1');
  await page.getByRole('button', { name: 'Submit request', exact: true }).click();
  await expect(page.getByText('Slot-change request submitted.', { exact: true })).toBeVisible();
  expect(submitted).toEqual({ courseCode: course.code, currentSlotId: slot.id, preferenceNote: '' });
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
