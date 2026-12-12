import { test, expect } from '@playwright/test';

// Browser checks for the five smart planning features, with the API mocked:
// smart draft builder, term demand planner, GPA planner and probation watch,
// graduation roadmap, and the request turnaround tracker.
// Run: npx playwright test tests/smart-planning.spec.js --output=test-results/smart-planning

const STUDENT_ID = '64b0000000000000000000bb';
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function signIn(page, role, fullName = 'QA User') {
  await page.route(/fonts\.(googleapis|gstatic)\.com|fontshare\.com/, (route) => route.abort());
  // Anything a test does not mock answers 404 here, so no test depends on a running backend.
  await page.route('**/api/**', (route) => json(route, { message: 'Not mocked in this test' }, 404));
  await page.route('**/api/notifications/unread-count', (route) => json(route, { count: 0 }));
  await page.route('**/api/notifications', (route) => json(route, []));
  await page.route('**/api/advising-reminders', (route) => json(route, null));
  await page.addInitScript(({ role, fullName }) => {
    localStorage.setItem('user', JSON.stringify({ role, fullName }));
    localStorage.setItem('token', 'qa-token');
  }, { role, fullName });
}

const slot = (id, type, groupNumber, day, startTime, endTime) => ({ id, type, groupNumber, day, startTime, endTime, room: 'H1', remainingCapacity: 20 });
function draftPayload(assigned = {}) {
  const course = (courseCode, courseName, slots) => ({ courseCode, courseName, category: 'core', creditHours: 4, mandatory: false, slots, assignedSlots: assigned[courseCode] || [] });
  return {
    student: { id: STUDENT_ID, studentId: '64-20001', fullName: 'Omar Hassan', major: 'CS', currentSemester: 5 },
    term: { id: 't1', name: 'Winter', academicYear: '2026/2027' },
    terms: [{ id: 't1', name: 'Winter', academicYear: '2026/2027' }],
    draft: { status: 'Draft', editable: true, termLocked: true, mandatorySelected: true, reviewRequiredAfterReopen: false, reopeningReason: '',
      note: '', savedAt: null, savedBy: null, outstanding: [], bachelorProject: null, courses: [
        course('CSEN 501', 'Data Base I', [slot('a1', 'Lecture', 1, 'Saturday', '08:15', '09:45'), slot('a2', 'Lecture', 2, 'Monday', '08:15', '09:45')]),
        course('CSEN 503', 'Networks', [slot('b1', 'Lecture', 1, 'Saturday', '08:15', '09:45'), slot('b2', 'Lecture', 2, 'Sunday', '10:00', '11:30')]),
      ] },
    hours: { allowance: 30, approvedExtraHours: 0, limit: 30, mandatoryHours: 0, selected: 8, extraHoursUsed: 0, remaining: 22, onProbation: false },
    validation: { valid: false, issues: [{ code: 'MISSING_REQUIRED_SLOT', message: 'Assign a lecture slot for CSEN 501.' }] },
    processing: { canProcess: false, issues: [] },
    mandatoryCourses: [], eligibleCourses: [],
  };
}
const preference = (index, type, met, item) => ({ index, type, met, item });
const option = (id, metCount, slotIds, days) => ({
  id, label: `Option ${id}`, metCount, totalPreferences: 2, summary: `Meets ${metCount} of 2 preferences`, days,
  preferences: [preference(0, 'dayOff', metCount > 0, { type: 'dayOff', day: 'Saturday' }), preference(1, 'preferredDay', metCount > 1, { type: 'preferredDay', day: 'Monday' })],
  assignments: [{ courseCode: 'CSEN 501', slotIds: [slotIds[0]] }, { courseCode: 'CSEN 503', slotIds: [slotIds[1]] }],
  sessions: [
    { id: slotIds[0], courseCode: 'CSEN 501', type: 'Lecture', groupNumber: slotIds[0] === 'a2' ? 2 : 1, day: slotIds[0] === 'a2' ? 'Monday' : 'Saturday', startTime: '08:15', endTime: '09:45', room: 'H1' },
    { id: slotIds[1], courseCode: 'CSEN 503', type: 'Lecture', groupNumber: 2, day: 'Sunday', startTime: '10:00', endTime: '11:30', room: 'H1' },
  ],
});

test('smart draft builder: the advisor gets scored options and saves one', async ({ page }) => {
  await signIn(page, 'Advisor');
  let saved = null;
  await page.route(`**/api/preferences/student/${STUDENT_ID}`, (route) => json(route, { preferences: null }));
  await page.route(`**/api/students/${STUDENT_ID}/draft-schedule`, (route) => json(route, draftPayload(saved || {})));
  await page.route(`**/api/students/${STUDENT_ID}/draft-schedule/suggestions`, (route) => json(route, {
    options: [option(1, 2, ['a2', 'b2'], ['Sunday', 'Monday']), option(2, 0, ['a1', 'b2'], ['Saturday', 'Sunday'])],
    problems: [], totalPreferences: 2, truncated: false, message: 'Only 2 clash-free timetables exist for these courses.',
  }));
  await page.route(`**/api/students/${STUDENT_ID}/draft-schedule/slots`, (route) => {
    const body = route.request().postDataJSON();
    saved = Object.fromEntries(body.assignments.map((a) => [a.courseCode, a.slotIds]));
    return json(route, { message: 'Slot assignments saved.', ...draftPayload(saved) });
  });
  await page.goto(`/advisor/students/${STUDENT_ID}/draft-schedule`);
  await page.getByRole('button', { name: 'Suggest timetable' }).click();
  await expect(page.getByRole('heading', { name: 'Option 1' })).toBeVisible();
  await expect(page.locator('.suggestion-option')).toHaveCount(2);
  await expect(page.getByText('Meets 2 of 2 preferences')).toBeVisible();
  await expect(page.getByText('Only 2 clash-free timetables exist for these courses.')).toBeVisible();
  await expect(page.locator('.suggestion-option').first().getByText('Met', { exact: true })).toHaveCount(2);
  await expect(page.locator('.suggestion-option').nth(1).getByText('Not met', { exact: true })).toHaveCount(2);

  await page.getByRole('button', { name: /^Use option 1/ }).click();
  await expect(page.getByText('Saved to the draft')).toBeVisible();
  expect(saved).toEqual({ 'CSEN 501': ['a2'], 'CSEN 503': ['b2'] });
  // The group pickers restart from the saved groups, with nothing left unsaved.
  await expect(page.locator('.group-table select').first()).toHaveValue('2');
  await expect(page.getByRole('button', { name: 'Save slot assignments' })).toBeDisabled();
});

test('smart draft builder: problems and errors are explained, and a locked draft has no suggestions', async ({ page }) => {
  await signIn(page, 'Coordinator');
  await page.route(`**/api/preferences/student/${STUDENT_ID}`, (route) => json(route, { preferences: null }));
  let locked = false;
  await page.route(`**/api/students/${STUDENT_ID}/draft-schedule`, (route) => {
    const payload = draftPayload();
    if (locked) { payload.draft.status = 'Ready for Student Review'; payload.draft.editable = false; }
    return json(route, payload);
  });
  let mode = 'problems';
  await page.route(`**/api/students/${STUDENT_ID}/draft-schedule/suggestions`, (route) => (mode === 'error'
    ? json(route, { message: 'Could not suggest a timetable' }, 500)
    : json(route, { options: [], totalPreferences: 0, truncated: false, message: 'Some courses cannot be timetabled yet. Resolve them and try again.',
      problems: [{ courseCode: 'CSEN 501', message: 'Every lecture group of CSEN 501 is full.' }] })));
  await page.goto(`/coordinator/students/${STUDENT_ID}/draft-schedule`);
  await page.getByRole('button', { name: 'Suggest timetable' }).click();
  await expect(page.getByText('Every lecture group of CSEN 501 is full.')).toBeVisible();
  await expect(page.locator('.suggestion-option')).toHaveCount(0);
  mode = 'error';
  await page.getByRole('button', { name: 'Suggest again' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'Could not suggest a timetable' })).toBeVisible();
  locked = true;
  await page.reload();
  await expect(page.getByRole('heading', { name: '3. Draft courses and groups' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Suggest timetable' })).toHaveCount(0);
});

const demandRow = (code, need, seats, over = {}) => ({ courseId: `c-${code}`, offeringId: `o-${code.replace(' ', '-')}`, code, name: `${code} name`, type: 'core', published: true,
  need, demand: { placed: need - 1, repeating: 0, onPlan: 1 }, seats, shortfall: Math.max(0, need - seats), spare: Math.max(0, seats - need),
  bottleneck: need > seats ? 'Tutorial' : null, seatsByType: [{ type: 'Lecture', groups: 1, seats: 300, assigned: need }, { type: 'Tutorial', groups: 2, seats, assigned: need }],
  status: need > seats ? 'shortfall' : 'ok', nextGroupNumber: 3, nextGroupByType: { Lecture: 2, Tutorial: 3, Lab: 1 }, merges: [], ...over });
const demandReport = (rows) => ({ term: { id: 't1', name: 'Winter', academicYear: '2026/2027' }, rows, cohortDemand: true,
  summary: { courses: rows.length, shortfalls: rows.filter((r) => r.shortfall > 0).length, studentsWithoutSeat: rows.reduce((sum, r) => sum + r.shortfall, 0), mergeCandidates: 0, students: 90 } });

test('term demand planner: a shortfall is listed first and clears when a group is added', async ({ page }) => {
  await signIn(page, 'Administrator');
  let added = null;
  let reply = 'invalid';
  await page.route('**/api/terms', (route) => json(route, [{ _id: 't1', name: 'Winter', academicYear: '2026/2027', termStart: '2020-01-01', termEnd: '2099-01-01' }]));
  await page.route('**/api/offerings/demand/term/t1', (route) => json(route, demandReport([
    demandRow('CSEN 501', 85, added ? 85 : 60), demandRow('MATH 501', 20, 300), demandRow('CSEN 999', 0, 300, { demand: { placed: 0, repeating: 0, onPlan: 0 } }),
  ])));
  await page.route('**/api/offerings/o-CSEN-501/slots', (route) => {
    if (reply === 'invalid') return json(route, { message: 'Please fix the highlighted fields', errors: { room: 'Room is required' } }, 400);
    if (reply === 'clash') return json(route, { message: 'This change would create a timetable conflict', clashes: ['Room C1 is already used by MATH 501 Tutorial 1 (Sunday 08:15-09:45, C1)'] }, 409);
    added = route.request().postDataJSON();
    return json(route, {}, 201);
  });
  await page.goto('/administrator/demand-planner');
  const table = page.getByRole('table', { name: 'Course demand and seats' });
  await expect(table.locator('tbody tr')).toHaveCount(2); // courses nobody needs are hidden by default
  await expect(table.locator('tbody tr').first()).toContainText('CSEN 501');
  await expect(table.locator('tbody tr').first()).toContainText('Short by 25 · tutorial seats');
  await expect(page.getByText('1 course is short of seats.')).toBeVisible();
  await page.getByLabel('Show').selectOption('all');
  await expect(table.locator('tbody tr')).toHaveCount(3);
  await page.getByLabel('Show').selectOption('short');
  await expect(table.locator('tbody tr')).toHaveCount(1);

  await page.getByRole('button', { name: 'Add a group to CSEN 501' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Session type')).toHaveValue('Tutorial');
  await expect(dialog.getByLabel('Group number')).toHaveValue('3');
  await expect(dialog.getByLabel('Seats')).toHaveValue('25');
  await dialog.getByLabel('Session type').selectOption('Lecture');
  await expect(dialog.getByLabel('Group number')).toHaveValue('2');
  await dialog.getByLabel('Session type').selectOption('Tutorial');
  await dialog.getByRole('button', { name: 'Add group', exact: true }).click();
  await expect(dialog.getByText('Room is required')).toBeVisible();
  reply = 'clash';
  await dialog.getByLabel('Room').fill('C1');
  await dialog.getByRole('button', { name: 'Add group', exact: true }).click();
  await expect(dialog.getByText(/Room C1 is already used by MATH 501/)).toBeVisible();
  reply = 'ok';
  await dialog.getByRole('button', { name: 'Add group', exact: true }).click();
  await expect(page.getByText('Tutorial group 3 added to CSEN 501')).toBeVisible();
  expect(added).toMatchObject({ type: 'Tutorial', groupNumber: 3, day: 'Sunday', room: 'C1', maxCapacity: 25 });
  await expect(page.getByText('No course is short of seats in this term.')).toBeVisible();
  await expect(page.getByText('Every course has enough seats for the students who need it.')).toBeVisible();
});

const projection = (projectedGpa, expected = {}) => {
  const probation = projectedGpa >= 3.7;
  return {
    probationLine: 3.7,
    current: { gpa: 3.6, creditHours: 100, standing: 'Good Academic Standing' },
    projected: { gpa: projectedGpa, creditHours: 100, standing: probation ? 'Probation' : 'Good Academic Standing', margin: Math.round((3.7 - projectedGpa) * 10) / 10 },
    crossesLine: probation,
    target: Object.keys(expected).length === 2 ? null : { achievable: true, alwaysSafe: false, grade: 'C', points: 3, gpa: 3.6, courses: 2 - Object.keys(expected).length, creditHours: 8 },
    courses: [{ registrationId: 'r1', code: 'CSEN 501', name: 'Data Base I', creditHours: 6, term: 'Winter 2026/2027', expectedGrade: expected.r1 || null },
      { registrationId: 'r2', code: 'CSEN 503', name: 'Networks', creditHours: 4, term: 'Winter 2026/2027', expectedGrade: expected.r2 || null }],
    expectedGrades: Object.entries(expected).map(([registrationId, grade]) => ({ registrationId, grade })),
  };
};
const plannerPage = (body) => ({ student: { studentId: '64-20001', fullName: 'Omar Hassan' }, grades: ['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'F'], savedAt: null, ...body });

test('GPA planner: the standing flips as grades change, and saving shares the projection', async ({ page }) => {
  await signIn(page, 'Advising Student', 'Omar Hassan');
  let saved = null;
  await page.route('**/api/gpa-planner/me', (route) => {
    if (route.request().method() === 'PUT') {
      saved = route.request().postDataJSON();
      return json(route, { message: 'Expected grades saved. Your advisor can now see this projection.', ...plannerPage(projection(3.8, { r1: 'F', r2: 'F' })), savedAt: '2026-12-12T10:00:00Z' });
    }
    return json(route, plannerPage(projection(3.6)));
  });
  await page.route('**/api/gpa-planner/me/preview', (route) => {
    const { grades } = route.request().postDataJSON();
    const expected = Object.fromEntries(grades.map((g) => [g.registrationId, g.grade]));
    return json(route, projection(grades.some((g) => g.grade === 'F') ? 3.8 : 3.4, expected));
  });
  await page.goto('/advising-student/gpa-planner');
  const figures = page.locator('.gpa-figures');
  await expect(figures).toContainText('3.6');
  await expect(page.getByText('To stay clear of probation you need an average of C or better in the 2 courses (8 credit hours).')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save expected grades' })).toBeDisabled();

  await page.getByLabel('Expected grade for CSEN 501').selectOption('F');
  await expect(page.getByText('With these grades your GPA would reach 3.8 and you would be on probation.')).toBeVisible();
  await expect(figures.getByText('Probation', { exact: true })).toBeVisible();
  await page.getByLabel('Expected grade for CSEN 501').selectOption('B');
  await expect(page.getByText('you would be on probation')).toHaveCount(0);
  await expect(figures).toContainText('3.4');
  await expect(page.getByText('You have unsaved changes.')).toBeVisible();

  await page.getByLabel('Expected grade for CSEN 501').selectOption('F');
  await page.getByLabel('Expected grade for CSEN 503').selectOption('F');
  await page.getByRole('button', { name: 'Save expected grades' }).click();
  await expect(page.getByText('Expected grades saved. Your advisor can now see this projection.').first()).toBeVisible();
  expect(saved).toEqual({ grades: [{ registrationId: 'r1', grade: 'F' }, { registrationId: 'r2', grade: 'F' }] });
  await expect(page.getByRole('button', { name: 'Save expected grades' })).toBeDisabled();
  await page.getByRole('button', { name: 'Clear grades' }).click();
  await expect(page.getByLabel('Expected grade for CSEN 501')).toHaveValue('');
});

test('GPA planner: a student with no courses in progress, and a load failure', async ({ page }) => {
  await signIn(page, 'Normal Student');
  let fail = false;
  await page.route('**/api/gpa-planner/me', (route) => (fail ? json(route, { message: 'Could not load the GPA planner' }, 500)
    : json(route, plannerPage({ ...projection(3.6), courses: [], target: null, crossesLine: false }))));
  await page.goto('/normal-student/gpa-planner');
  await expect(page.getByText('You have no courses in progress, so there is nothing to project yet. Your GPA is 3.6.')).toBeVisible();
  fail = true;
  await page.reload();
  await expect(page.getByRole('alert').filter({ hasText: 'Could not load the GPA planner' })).toBeVisible();
});

test('probation watch: the advisor sees students near the line with their projection', async ({ page }) => {
  await signIn(page, 'Advisor');
  const row = (fullName, gpa, over = {}) => ({ _id: `id-${fullName}`, studentId: '64-20001', fullName, email: 'x@student.guc.edu.eg', studentType: 'Advising Student', major: 'CS', currentSemester: 5,
    advisor: null, gpa, standing: gpa >= 3.7 ? 'Probation' : 'Good Academic Standing', distance: Math.round(Math.abs(gpa - 3.7) * 10) / 10, status: gpa >= 3.7 ? 'On probation' : 'At risk',
    projectedGpa: null, projectedStanding: null, outlook: 'No projection yet', plannedAt: null, ...over });
  let empty = false;
  await page.route('**/api/gpa-planner/watchlist', (route) => json(route, empty
    ? { probationLine: 3.7, band: 0.5, summary: { total: 0, atRisk: 0, onProbation: 0, withProjection: 0, expectedToEnter: 0, expectedToRecover: 0 }, students: [] }
    : { probationLine: 3.7, band: 0.5, summary: { total: 2, atRisk: 1, onProbation: 1, withProjection: 1, expectedToEnter: 1, expectedToRecover: 0 },
      students: [row('Omar Hassan', 3.6, { projectedGpa: 3.8, projectedStanding: 'Probation', outlook: 'Expected to enter probation', plannedAt: '2026-12-12T10:00:00Z' }), row('Sara Ali', 3.7)] }));
  await page.goto('/advisor/probation-watch');
  const rows = page.locator('tbody tr');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('Omar Hassan');
  await expect(rows.first()).toContainText('At risk');
  await expect(rows.first()).toContainText('0.1 below');
  await expect(rows.first()).toContainText('Expected to enter probation');
  await expect(rows.nth(1)).toContainText('On the line');
  await expect(rows.nth(1)).toContainText('No projection yet');
  await expect(page.getByRole('columnheader', { name: 'Advisor' })).toHaveCount(0); // a Coordinator-only column
  empty = true;
  await page.getByRole('button', { name: 'Refresh' }).click();
  await expect(page.getByText('None of your assigned students is within 0.5 of the probation line.')).toBeVisible();
  empty = false;
  await page.getByRole('button', { name: 'Refresh' }).click();
  await rows.first().click(); // a row opens that student's details page
  await expect(page).toHaveURL(/\/advisor\/students\/id-Omar%20Hassan$/);
});

const roadmapCourse = (code, semester, status, prerequisites, dependents, delayTerms) => ({ code, name: `${code} name`, creditHours: 6, semester, status, prerequisites, dependents,
  unlocksCount: dependents.length, plannedTerm: status === 'remaining' ? 'Spring 2026/2027' : null,
  impact: { delayTerms, newGraduation: delayTerms ? 'Spring 2028/2029' : null,
    message: status === 'passed' ? 'Already passed. It no longer affects your graduation term.'
      : delayTerms ? `Failing this delays graduation by ${delayTerms} terms, to Spring 2028/2029.` : 'Failing this does not delay graduation: it can be retaken without moving the last term.' } });
const roadmapPayload = { student: { id: STUDENT_ID, studentId: '64-20001', fullName: 'Omar Hassan', major: 'CS', currentSemester: 3 },
  graduation: { known: true, term: 'Spring 2027/2028', termsRemaining: 3, message: 'Earliest graduation this plan reaches: Spring 2027/2028.' },
  summary: { total: 4, passed: 1, current: 0, failed: 1, remaining: 2, waived: 0, outstanding: 3, criticalCourses: 1, worstDelay: 2 },
  semesters: [1, 2, 3],
  courses: [roadmapCourse('CSEN 102', 1, 'passed', [], ['CSEN 202'], 0), roadmapCourse('CSEN 202', 2, 'failed', ['CSEN 102'], ['CSEN 301'], 2),
    roadmapCourse('CSEN 301', 3, 'remaining', ['CSEN 202'], [], 0), roadmapCourse('MATH 301', 3, 'remaining', [], [], 0)],
  assumptions: ['Assumes up to 30 credit hours each term and that every planned course is passed first time.'] };

test('graduation roadmap: the map is drawn and selecting a course shows the delay', async ({ page }) => {
  await signIn(page, 'Advising Student', 'Omar Hassan');
  await page.route('**/api/graduation-roadmap/me', (route) => json(route, roadmapPayload));
  await page.goto('/advising-student/roadmap');
  await expect(page.locator('.roadmap-graduation')).toHaveText('Spring 2027/2028');
  await expect(page.locator('.roadmap-node')).toHaveCount(4);
  await expect(page.locator('.roadmap-edge')).toHaveCount(2);
  await expect(page.locator('.roadmap-node.is-passed')).toHaveCount(1);
  await expect(page.locator('.roadmap-node.is-failed')).toHaveCount(1);
  // The course whose failure costs the most is selected first.
  const selected = page.locator('.roadmap-selected');
  await expect(selected.getByRole('heading')).toHaveText('CSEN 202 CSEN 202 name');
  await expect(selected).toContainText('Failing this delays graduation by 2 terms, to Spring 2028/2029.');
  await expect(selected).toContainText('CSEN 102');
  await expect(page.locator('.roadmap-edge.is-active')).toHaveCount(2);

  await page.getByRole('button', { name: /^CSEN 102 / }).click();
  await expect(selected).toContainText('Already passed. It no longer affects your graduation term.');
  await expect(page.getByRole('button', { name: /^CSEN 102 / })).toHaveAttribute('aria-pressed', 'true');
  // Keyboard: focus a course and press Enter.
  await page.getByRole('button', { name: /^MATH 301 / }).focus();
  await page.keyboard.press('Enter');
  await expect(selected.getByRole('heading')).toHaveText('MATH 301 MATH 301 name');
  await expect(selected).toContainText('No prerequisites');
  await page.getByRole('table', { name: 'Courses that delay graduation if failed' }).locator('tbody tr').first().click();
  await expect(selected.getByRole('heading')).toHaveText('CSEN 202 CSEN 202 name');
});

test('graduation roadmap: staff open a student\'s map, and plan problems and errors are shown', async ({ page }) => {
  await signIn(page, 'Coordinator');
  let mode = 'blocked';
  await page.route(`**/api/graduation-roadmap/student/${STUDENT_ID}`, (route) => {
    if (mode === 'error') return json(route, { message: 'Student not found' }, 404);
    return json(route, { ...roadmapPayload, graduation: { known: false, term: null, termsRemaining: null, message: 'No offering season is configured for CSEN 301.' },
      courses: roadmapPayload.courses.map((c) => ({ ...c, impact: { delayTerms: null, newGraduation: null, message: 'The delay cannot be worked out until the plan problem above is fixed.' } })),
      summary: { ...roadmapPayload.summary, criticalCourses: 0 } });
  });
  await page.goto(`/coordinator/students/${STUDENT_ID}/roadmap`);
  await expect(page.getByText('Omar Hassan (64-20001) · CS · Semester 3')).toBeVisible();
  await expect(page.getByText('No offering season is configured for CSEN 301.')).toBeVisible();
  await expect(page.getByText('Failing any single course would not move the graduation term.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Back to student' })).toHaveAttribute('href', `/coordinator/students/${STUDENT_ID}`);
  mode = 'error';
  await page.reload();
  await expect(page.getByRole('alert').filter({ hasText: 'Student not found' })).toBeVisible();
  await expect(page.locator('.roadmap-node')).toHaveCount(0);
});

const overdueItem = (escalated) => ({ key: 'exit_exam_decision', escalationKey: 'exit_exam_decision:x1', reference: 'x1', type: 'Exit-exam request', step: 'Coordinator decision', owner: 'Coordinator',
  student: { id: 's1', fullName: 'Nour Ibrahim', studentId: '64-20006' }, description: 'MATH 501 · exit exam', waitingSince: '2026-12-08T08:00:00Z',
  waitingHours: 100, targetHours: 48, overdueHours: 52, escalated, escalatedAt: escalated ? '2026-12-12T10:00:00Z' : null });
const turnaroundReport = (escalated, overdue = true) => ({
  rows: [{ key: 'exit_exam_decision', type: 'Exit-exam request', step: 'Coordinator decision', owner: 'Coordinator', targetHours: 48, completed: 4, averageHours: 30.5, medianHours: 28,
    longestHours: 61, withinTarget: 75, pending: overdue ? 1 : 0, oldestPendingHours: overdue ? 100 : null, overdue: overdue ? 1 : 0 }],
  overdue: overdue ? [overdueItem(escalated)] : [],
  summary: { completed: 4, pending: overdue ? 1 : 0, overdue: overdue ? 1 : 0, escalated: overdue && escalated ? 1 : 0, withinTarget: 75 } });

test('request turnaround: overdue requests are listed and escalated, and the bell is refreshed', async ({ page }) => {
  await signIn(page, 'Coordinator');
  let escalated = false;
  let listCalls = 0;
  await page.route('**/api/notifications', (route) => { listCalls += 1; return json(route, []); });
  await page.route('**/api/turnaround', (route) => json(route, turnaroundReport(escalated)));
  await page.route('**/api/turnaround/escalate', (route) => {
    const first = !escalated;
    escalated = true;
    return json(route, { message: first ? '1 overdue request was escalated.' : 'Every overdue request has already been escalated.', overdue: 1, escalated: first ? 1 : 0, notifications: first ? 1 : 0, report: turnaroundReport(true) });
  });
  await page.goto('/coordinator/turnaround');
  const overdue = page.getByRole('table', { name: 'Requests past their target time' }).locator('tbody tr');
  await expect(overdue).toHaveCount(1);
  await expect(overdue.first()).toContainText('Nour Ibrahim');
  await expect(overdue.first()).toContainText('4 days 4 hours');
  await expect(overdue.first()).toContainText('Target 2 days');
  await expect(overdue.first()).toContainText('Not escalated yet');
  const steps = page.getByRole('table', { name: 'Waiting time by request type and step' }).locator('tbody tr');
  await expect(steps.first()).toContainText('1 day 7 hours'); // 30.5 hours average
  await expect(steps.first()).toContainText('75%');

  const before = listCalls;
  await page.getByRole('button', { name: 'Check for overdue requests' }).click();
  await expect(page.getByText('1 overdue request was escalated.')).toBeVisible();
  await expect(overdue.first()).toContainText('Escalated');
  await expect(overdue.first()).not.toContainText('Not escalated yet');
  await expect.poll(() => listCalls).toBeGreaterThan(before);
  await page.getByRole('button', { name: 'Check for overdue requests' }).click();
  await expect(page.getByText('Every overdue request has already been escalated.')).toBeVisible();
});

test('request turnaround: nothing overdue, and a failed check keeps the report on screen', async ({ page }) => {
  await signIn(page, 'Coordinator');
  await page.route('**/api/turnaround', (route) => json(route, turnaroundReport(false, false)));
  await page.route('**/api/turnaround/escalate', (route) => json(route, { message: 'Could not check for overdue requests.' }, 500));
  await page.goto('/coordinator/turnaround');
  await expect(page.getByText('No request is past its target time.')).toBeVisible();
  await page.getByRole('button', { name: 'Check for overdue requests' }).click();
  await expect(page.getByText('Could not check for overdue requests.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Waiting time by request type and step' })).toBeVisible();
});

test('the new pages fit a phone without the content scrolling sideways', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await signIn(page, 'Advising Student', 'Omar Hassan');
  await page.route('**/api/graduation-roadmap/me', (route) => json(route, roadmapPayload));
  await page.route('**/api/gpa-planner/me', (route) => json(route, plannerPage(projection(3.6))));
  const sticksOut = () => page.evaluate(() => {
    const width = document.documentElement.clientWidth;
    const clipped = (el) => { for (let p = el.parentElement; p; p = p.parentElement) { if (getComputedStyle(p).overflowX !== 'visible') return true; } return false; };
    return [...document.querySelectorAll('main *')].filter((el) => el.getBoundingClientRect().right > width + 1 && !clipped(el)).length;
  });
  await page.goto('/advising-student/roadmap');
  await expect(page.locator('.roadmap-node')).toHaveCount(4);
  expect(await sticksOut()).toBe(0);
  await page.goto('/advising-student/gpa-planner');
  await expect(page.getByRole('heading', { name: 'Projection' })).toBeVisible();
  expect(await sticksOut()).toBe(0);
});
