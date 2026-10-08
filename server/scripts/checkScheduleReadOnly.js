// Read-only smoke checks against a running API and the project's seeded accounts.
// Uses no database reset, registration updates, or account updates.
const assert = require('node:assert/strict');
const { advisors } = require('../src/data/users');
const baseURL = process.env.SCHEDULE_QA_API || 'http://localhost:5000/api';
const password = process.env.SCHEDULE_QA_PASSWORD || 'Password123!';
let checks = 0;
async function call(path, token, options = {}) {
  const response = await fetch(`${baseURL}${path}`, {
    ...options, signal: AbortSignal.timeout(15000),
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
  });
  return { status: response.status, body: await response.json() };
}
async function login(email) {
  const result = await call('/auth/login', null, { method: 'POST', body: JSON.stringify({ email, password }) });
  assert.equal(result.status, 200, `Test account login failed: ${email}`);
  return result.body;
}
async function expectStatus(path, token, status) {
  const result = await call(path, token);
  assert.equal(result.status, status, `${path}: expected ${status}, got ${result.status}`);
  checks += 1;
  return result.body;
}
function slots(schedule) {
  return Object.fromEntries(['lecture', 'tutorial', 'lab'].map((type) => [type, (schedule[type] || []).map(({ groupNumber, day, startTime, endTime, room }) =>
    ({ groupNumber, day, startTime, endTime, room })).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))]));
}
(async () => {
  await expectStatus('/schedules/me', null, 401);
  const studentSessions = [];
  for (const email of ['rana.khaled@student.guc.edu.eg', 'mariam.sherif@student.guc.edu.eg']) {
    const account = await login(email);
    const schedule = await expectStatus('/schedules/me', account.token, 200);
    const registered = await expectStatus('/students/me/registered-courses', account.token, 200);
    for (const course of schedule.courses) {
      const source = registered.courses.find((item) => item.offeringId === course.offeringId);
      assert.ok(source, `Current schedule offering is missing from registered courses: ${course.code}`);
      assert.equal(course.code, source.code);
      assert.equal(course.name, source.name);
      assert.deepEqual(slots(course.schedule), slots(source.schedule));
      checks += 1;
    }
    for (const key of ['password', 'tokenVersion', 'resetOtpHash']) assert.ok(!(key in schedule.student));
    console.log(`${account.user.role}: ${schedule.courses.length} current courses; all assigned times/locations match registrations`);
    studentSessions.push({ account, schedule });
  }
  const target = studentSessions[1].schedule.student;
  for (const { account } of studentSessions) await expectStatus(`/schedules/student/${target.id}`, account.token, 403);
  const coordinator = await login('coordinator@guc.edu.eg');
  const administrator = await login('admin@guc.edu.eg');
  for (const account of [coordinator, administrator]) {
    for (const key of [target.id, target.studentId]) {
      const schedule = await expectStatus(`/schedules/student/${key}`, account.token, 200);
      assert.deepEqual(schedule.courses, studentSessions[1].schedule.courses);
    }
    await expectStatus('/schedules/me', account.token, 403);
  }
  const detail = await expectStatus(`/students/${target.id}`, coordinator.token, 200);
  if (detail.advisor?.email) {
    const assignedAdvisor = await login(detail.advisor.email);
    const schedule = await expectStatus(`/schedules/student/${target.id}`, assignedAdvisor.token, 200);
    assert.deepEqual(schedule.courses, studentSessions[1].schedule.courses);
    await expectStatus('/schedules/me', assignedAdvisor.token, 403);
  } else console.log('Assigned-advisor live case skipped: this student has no advisor. Covered in mocked API tests.');
  const other = advisors.find((advisor) => advisor.email !== detail.advisor?.email);
  const unrelatedAdvisor = await login(other.email);
  await expectStatus(`/schedules/student/${target.id}`, unrelatedAdvisor.token, 404);
  await expectStatus('/schedules/student/bad-id', coordinator.token, 400);
  await expectStatus('/schedules/student/00-00000', coordinator.token, 404);
  console.log(`PASS: ${checks} read-only live API checks; no records changed.`);
})().catch((error) => { console.error(`FAIL: ${error.message}`); process.exitCode = 1; });
