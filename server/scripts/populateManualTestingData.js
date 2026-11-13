/*
 * Prepare the existing demo accounts for manual acceptance testing.
 * No users are created. Application handlers/services and schemas remain untouched.
 * Run without --apply for a read-only preview. See docs/manual-testing-data.md.
 */
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const mongoose = require('mongoose');
const { EJSON } = require('bson');
const jwt = require('jsonwebtoken');
const request = require('supertest');
require('dotenv').config({ path: path.join(__dirname, '../.env'), quiet: true });

const model = (name) => require(`../src/models/${name}`);
const User = model('User');
const Term = model('Term');
const Course = model('Course');
const Offering = model('CourseOffering');
const Registration = model('CourseRegistration');
const Draft = model('AdvisingScheduleDraft');
const Group = model('StandardScheduleGroup');
const SlotRequest = model('SlotChangeRequest');
const Removal = model('MandatoryCourseRemovalRequest');
const { calculateGpa } = require('../src/utils/calculateGpa');
const { classifyGpa } = require('../src/constants/grading');
const { buildContext } = require('../src/controllers/draftScheduleController');
const validateDraft = require('../src/utils/validateAdvisingDraft');
const app = require('../src/app'); // No scheduler, SMTP, gateway or calendar startup.
const ID = (x) => String(x?._id || x || '');
const ownedId = (key) => new mongoose.Types.ObjectId(crypto.createHash('sha256').update(`manual-testing-v1:${key}`).digest('hex').slice(0, 24));
const flag = (name) => process.argv.includes(name);
const argument = (name, fallback) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : fallback;
const outputDir = path.resolve(argument('--output-dir', path.join(__dirname, '../../../ACL-TEAM-manual-testing/private')));
const stateFile = path.join(outputDir, 'population-state.json');
const tag = '[Manual QA v1]';
const days = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const periods = [['08:15', '09:45'], ['10:00', '11:30'], ['11:45', '13:15'], ['13:45', '15:15'], ['15:45', '17:15']];
let state;
let users;
let courses;
let active;
const termCache = new Map();
const offeringCache = new Map();
const byStudent = (s) => users.find((u) => u.studentId === s);
const byCode = (c) => courses.find((x) => x.code === c);
const actor = (s) => users.find((u) => ID(u) === ID(s.advisor));
const coordinator = () => users.find((u) => u.role === 'Coordinator');

async function saveState() {
  const temporary = `${stateFile}.tmp`;
  await fs.writeFile(temporary, EJSON.stringify(state, { relaxed: false }), { mode: 0o600 });
  await fs.rename(temporary, stateFile);
}

async function checkpoint(name, fn) {
  if (state.completed.includes(name)) return;
  console.log(`Preparing: ${name}`);
  await fn();
  state.completed.push(name);
  await saveState();
}

async function api(user, method, endpoint, body, expected = [200, 201]) {
  const secret = process.env.JWT_SECRET?.trim();
  if (!secret) throw new Error('JWT_SECRET must be configured for authenticated preparation checks');
  const token = jwt.sign({ id: ID(user), tokenVersion: user.tokenVersion || 0 },
    secret, { expiresIn: '30m' });
  let call = request(app)[method](endpoint).set('Authorization', `Bearer ${token}`);
  if (body) call = call.send(body);
  const result = await call;
  if (!expected.includes(result.status)) {
    // Deliberately exclude server error details that could contain a connection URI.
    throw new Error(`${method.toUpperCase()} ${endpoint} returned ${result.status}: ${String(result.body?.message || 'unexpected response').replace(/mongodb[^\s]*/gi, '[redacted]')}`);
  }
  return result;
}

async function validatedInsert(Model, values, filter = { _id: values._id }) {
  if (await Model.exists(filter)) return Model.findOne(filter).lean();
  const doc = new Model(values);
  await doc.validate();
  return (await Model.create(doc)).toObject();
}

async function backup() {
  await fs.mkdir(outputDir, { recursive: true, mode: 0o700 });
  if (process.platform === 'win32') {
    const account = execFileSync('whoami', [], { encoding: 'utf8' }).trim();
    execFileSync('icacls', [outputDir, '/inheritance:r', '/grant:r', `${account}:(OI)(CI)F`], { stdio: 'ignore' });
  }
  const directory = path.join(outputDir, `population-backup-${new Date().toISOString().replace(/[:.]/g, '-')}`);
  await fs.mkdir(directory, { mode: 0o700 });
  const manifest = { database: mongoose.connection.db.databaseName, createdAt: new Date(), collections: [] };
  for (const { name } of await mongoose.connection.db.listCollections().toArray()) {
    if (name.startsWith('system.')) continue;
    const collection = mongoose.connection.db.collection(name);
    const docs = await collection.find({}).toArray();
    const content = docs.map((d) => EJSON.stringify(d, { relaxed: false })).join('\n') + (docs.length ? '\n' : '');
    await fs.writeFile(path.join(directory, `${name}.ndjson`), content, { mode: 0o600 });
    manifest.collections.push({ name, count: docs.length, sha256: crypto.createHash('sha256').update(content).digest('hex'), indexes: await collection.indexes() });
  }
  await fs.writeFile(path.join(directory, 'manifest.json'), EJSON.stringify(manifest, { relaxed: false }), { mode: 0o600 });
  return directory;
}

async function ensureTerm(name, startYear) {
  const academicYear = `${startYear}/${startYear + 1}`;
  const key = `${name}:${academicYear}`;
  if (termCache.has(key)) return termCache.get(key);
  const found = await Term.findOne({ name, academicYear }).lean();
  if (found) { termCache.set(key, found); return found; }
  const start = new Date(Date.UTC(name === 'Winter' ? startYear : startYear + 1, name === 'Winter' ? 8 : name === 'Spring' ? 1 : 6, 1));
  const end = new Date(Date.UTC(name === 'Winter' ? startYear + 1 : startYear + 1, name === 'Winter' ? 0 : name === 'Spring' ? 5 : 7, name === 'Winter' ? 31 : 28));
  const created = await validatedInsert(Term, { _id: ownedId(`term:${name}:${academicYear}`), name, academicYear, termStart: start, termEnd: end,
    teachingStart: start, teachingEnd: end, advisingDeadline: new Date(start.getTime() + 14 * 86400000), swapDeadline: new Date(start.getTime() + 21 * 86400000) });
  termCache.set(key, created);
  return created;
}

async function ensureOffering(course, term) {
  const key = `${ID(course)}:${ID(term)}`;
  if (offeringCache.has(key)) return offeringCache.get(key);
  const found = await Offering.findOne({ course: course._id, term: term._id }).lean();
  if (found) { offeringCache.set(key, found); return found; }
  const created = await validatedInsert(Offering, { _id: ownedId(`offering:${ID(course)}:${ID(term)}`), course: course._id, term: term._id,
    published: false, instructors: ['Demonstration timetable'], eligibleGroups: course.majors.map((major) => ({ major,
      semester: course.recommendedSemesterByMajor?.[major] || course.recommendedSemester || 9 })), slots: [] });
  offeringCache.set(key, created);
  return created;
}

async function academicHistory() {
  // Move only this baseline's demo histories. Original results/grades are preserved;
  // later Winter resits remain later than the failed attempt, with room before now.
  const terms = new Map((await Term.find().lean()).map((t) => [ID(t), t]));
  const offerings = new Map((await Offering.find().lean()).map((o) => [ID(o), o]));
  const baselineRegs = state.originalRegistrations;
  const targets = new Set();
  const operations = [];
  for (const row of baselineRegs.filter((r) => r.academicResult)) {
    const student = users.find((u) => ID(u) === ID(row.student));
    if (!student?.studentId) continue;
    const originalTerm = terms.get(ID(row.term));
    const course = courses.find((c) => ID(c) === ID(offerings.get(ID(row.offering))?.course));
    if (!originalTerm || !course) throw new Error('Historical registration has a missing reference');
    const even = student.currentSemester % 2 === 0;
    let year = Number(originalTerm.academicYear.slice(0, 4)) - (even ? 2 : 1);
    let season = originalTerm.name;
    if (season === 'Summer' && !course.offeringSeason.includes(season)) { season = 'Winter'; year = Number(originalTerm.academicYear.slice(0, 4)) - 1; }
    if (!course.offeringSeason.includes(season)) {
      if (season === 'Spring' && course.offeringSeason.includes('Winter')) { season = 'Winter'; year += 1; }
      else season = course.offeringSeason[0];
    }
    const term = await ensureTerm(season, year);
    const offering = await ensureOffering(course, term);
    const key = `${ID(student)}:${ID(offering)}`;
    if (targets.has(key)) throw new Error(`Historical attempt collision for ${student.studentId} / ${course.code}`);
    targets.add(key);
    operations.push({ updateOne: { filter: { _id: row._id }, update: { $set: { term: term._id, offering: offering._id } } } });
  }
  if (operations.length) await Registration.bulkWrite(operations, { ordered: true });
  // Mariam already has a normal account: retain the unattended attempt and add its
  // subsequent successful retake rather than changing her role or erasing the F.
  const mariam = byStudent('64-20004');
  const course = byCode('PHYSp 301');
  const term = await ensureTerm('Winter', 2025);
  const offering = await ensureOffering(course, term);
  await validatedInsert(Registration, { _id: ownedId('mariam:physics-retake'), student: mariam._id, term: term._id,
    offering: offering._id, grade: 'D', academicResult: 'passed', status: 'registered' }, { student: mariam._id, offering: offering._id });
  for (const student of users.filter((u) => u.studentId)) {
    const regs = await Registration.find({ student: student._id }).populate({ path: 'offering', populate: { path: 'course' } }).populate('term').lean();
    const calculated = calculateGpa(regs);
    const gpa = typeof calculated === 'number' ? calculated : calculated.gpa;
    if (!Number.isFinite(gpa) || classifyGpa(gpa).role !== student.role) throw new Error(`Academic repair would change ${student.studentId}'s role`);
    await User.updateOne({ _id: student._id }, { $set: { gpa, academicStanding: classifyGpa(gpa).academicStanding } });
  }
}

async function courseSelections() {
  const selections = {};
  for (const student of users.filter((u) => u.role === 'Advising Student')) {
    const context = await buildContext(student, { term: active._id }, null);
    const selected = context.mandatory.map((m) => m.code);
    let hours = selected.reduce((sum, code) => sum + byCode(code).creditHours, 0);
    for (const c of context.eligible.filter((c) => c.category !== 'elective')) {
      if (hours + c.creditHours <= context.allowance) { selected.push(c.code); hours += c.creditHours; }
    }
    for (const c of context.eligible.filter((c) => c.category === 'elective').slice(0, 2)) {
      if (hours + c.creditHours <= context.allowance) { selected.push(c.code); hours += c.creditHours; }
    }
    selections[student.studentId] = selected;
  }
  for (const student of users.filter((u) => u.role === 'Normal Student')) {
    const original = state.originalRegistrations.filter((r) => ID(r.student) === ID(student) && !r.academicResult && r.status === 'registered' && ID(r.term) === ID(active));
    const offerings = await Offering.find({ _id: { $in: original.map((r) => r.offering) } }).lean();
    selections[student.studentId] = offerings.map((o) => courses.find((c) => ID(c) === ID(o.course))?.code).filter(Boolean);
  }
  return selections;
}

function colorSessions(selections, catalog = courses) {
  const findCourse = (code) => catalog.find((c) => c.code === code);
  const graph = new Map();
  for (const codes of Object.values(selections)) {
    const nodes = codes.flatMap((code) => ['Lecture', 'Tutorial', 'Lab'].flatMap((type) => {
      const n = Math.ceil((findCourse(code)[`${type.toLowerCase()}Hours`] || 0) / 2);
      return Array.from({ length: n }, (_, index) => `${code}|${type}|${index}`);
    }));
    for (const node of nodes) {
      if (!graph.has(node)) graph.set(node, new Set());
      for (const other of nodes) if (other !== node) graph.get(node).add(other);
    }
  }
  const colors = {};
  while (Object.keys(colors).length < graph.size) {
    const remaining = [...graph.keys()].filter((key) => colors[key] === undefined);
    remaining.sort((a, b) => new Set([...graph.get(b)].map((n) => colors[n]).filter((x) => x !== undefined)).size
      - new Set([...graph.get(a)].map((n) => colors[n]).filter((x) => x !== undefined)).size || graph.get(b).size - graph.get(a).size || a.localeCompare(b));
    const key = remaining[0];
    const used = new Set([...graph.get(key)].map((n) => colors[n]));
    let color = 0;
    while (used.has(color)) color += 1;
    if (color >= 30) throw new Error('A planned course set needs more than 30 available periods');
    colors[key] = color;
  }
  return colors;
}

async function timetables() {
  const selections = state.selections;
  const colors = colorSessions(selections);
  state.slotIds = {};
  for (const code of [...new Set(Object.values(selections).flat())]) {
    const course = byCode(code);
    const offering = await ensureOffering(course, active);
    const slots = [];
    state.slotIds[code] = {};
    for (const groupNumber of [31, 32, 33]) {
      state.slotIds[code][groupNumber] = [];
      for (const key of Object.keys(colors).filter((key) => key.startsWith(`${code}|`))) {
        const [, type, occurrence] = key.split('|');
        const color = colors[key];
        const slotId = ownedId(`slot:${ID(active)}:${key}:${groupNumber}`);
        state.slotIds[code][groupNumber].push(slotId);
        slots.push({ _id: slotId, type, groupNumber, day: days[(Math.floor(color / 5) + groupNumber - 31) % 6],
          startTime: periods[color % 5][0], endTime: periods[color % 5][1], room: `${type === 'Lab' ? 'L' : 'C'}${courses.indexOf(course) + 1}.${groupNumber}`, maxCapacity: 50, assignedCount: 0 });
      }
    }
    const first = slots.find((s) => s.groupNumber === 31);
    if (first) {
      const spare = { ...first, _id: ownedId(`slot:${ID(active)}:${code}:alternative`), groupNumber: 34,
        room: `C${courses.indexOf(course) + 1}.34`, assignedCount: 0 };
      slots.push(spare);
      state.slotIds[code][34] = [spare._id];
    }
    if (code === 'EDPT 201') {
      const seminar = slots.filter((s) => s.groupNumber === 31).map((s) => ({ ...s,
        _id: ownedId(`slot:${ID(active)}:${ID(s)}:individual`), groupNumber: 39, maxCapacity: 1, room: 'C2.39' }));
      slots.push(...seminar);
      state.slotIds[code][39] = seminar.map((s) => s._id);
    }
    const existing = offering.slots.filter((s) => !slots.some((own) => ID(own) === ID(s)));
    const updated = new Offering({ ...offering, published: true, slots: [...existing, ...slots] });
    await updated.validate();
    await Offering.updateOne({ _id: offering._id }, { $set: { published: true, slots: updated.slots.toObject() } }, { runValidators: true });
  }
  await saveState();
}

async function reconcileOccupancy() {
  const owners = new Map();
  const record = (student, offering, slots) => {
    for (const slot of slots || []) {
      const key = `${ID(offering)}:${ID(slot)}`;
      if (!owners.has(key)) owners.set(key, new Set());
      owners.get(key).add(ID(student));
    }
  };
  const offerings = await Offering.find({ term: active._id }).lean();
  const courseOffering = new Map(offerings.map((o) => [ID(o.course), o]));
  for (const r of await Registration.find({ term: active._id, status: 'registered', academicResult: { $exists: false } }).lean()) record(r.student, r.offering, r.assignedSlots);
  for (const d of await Draft.find({ term: active._id }).lean()) for (const c of d.courses) {
    const o = courseOffering.get(ID(c.course));
    if (o) record(d.student, o._id, c.assignedSlots);
  }
  for (const o of offerings) {
    const updates = [];
    for (const s of o.slots) {
      const count = owners.get(`${ID(o)}:${ID(s)}`)?.size || 0;
      if (count > s.maxCapacity) throw new Error('Actual owners exceed a slot capacity');
      if (s.assignedCount !== count) updates.push(Offering.updateOne({ _id: o._id, 'slots._id': s._id }, { $set: { 'slots.$.assignedCount': count } }));
    }
    // Sequential writes avoid racing updates to the same offering.
    for (const update of updates) await update;
  }
}

async function drafts() {
  for (const student of users.filter((u) => u.role === 'Advising Student')) {
    const existing = await Draft.findOne({ student: student._id }).select('+lifecycleHistory').lean();
    if (existing?.status === 'Processed') {
      await api(coordinator(), 'post', `/api/students/${student.studentId}/schedule-lifecycle`, { action: 'reopened', reason: `${tag} Prepare the current demonstration timetable without discarding its earlier history.` });
    }
    const context = await buildContext(student, { term: active._id }, null);
    const coursesForDraft = state.selections[student.studentId].map((code) => {
      const c = byCode(code);
      return { course: c._id, courseCode: code, courseName: c.name, category: c.type, creditHours: c.creditHours,
        mandatory: context.mandatory.some((m) => m.code === code), assignedSlots: state.slotIds[code][student.studentId === '64-20001' && code === 'EDPT 201' ? 39 : 31] };
    });
    const values = { student: student._id, advisor: student.advisor, term: active._id, status: 'Draft', mandatorySelectedAt: new Date(),
      courses: coursesForDraft, approvedExtraHours: 0, bachelorProject: null, processedAt: null, processedSchedule: null,
      paymentChoice: null, settlementDecision: 'Pending', savedAt: new Date(), savedBy: actor(student)._id, savedByName: actor(student).fullName,
      note: `${tag} Current Winter timetable; all required contact sessions reserved. Even-semester students are taking Winter retakes while awaiting Spring.`,
      blockingStep: 'Advisor is preparing the draft schedule' };
    const doc = new Draft({ ...(existing || { _id: ownedId(`draft:${student.studentId}`) }), ...values });
    await doc.validate();
    // Keep the canonical catalogue's mixed-case codes. The app's uppercase setter
    // is a reported bug; do not change the catalogue or hide it with alias courses.
    values.courses = coursesForDraft;
    await Draft.collection.updateOne({ student: student._id }, { $set: { ...values, updatedAt: new Date() },
      $setOnInsert: { _id: doc._id, createdAt: new Date(), scheduleVersion: 0, lifecycleHistory: [], reviewRequiredAfterReopen: false, reopeningReason: '' } }, { upsert: true });
    await User.updateOne({ _id: student._id }, { $set: { scheduleStatus: 'Draft' } });
    // Preserve each registration, but retire out-of-season / superseded ungraded
    // enrolments. Processing will materialize the selected courses through its service.
    await Registration.updateMany({ student: student._id, term: active._id, academicResult: { $exists: false } },
      { $set: { status: 'dropped', assignedSlots: [] } });
  }
  await reconcileOccupancy();
}

async function normalGroups() {
  for (const student of users.filter((u) => u.role === 'Normal Student')) {
    for (const number of [31, 32, 33]) {
      const assignments = [];
      for (const code of state.selections[student.studentId]) {
        const offering = await Offering.findOne({ course: byCode(code)._id, term: active._id }).lean();
        assignments.push({ offering: offering._id, slotIds: state.slotIds[code][number] });
      }
      const groupId = ownedId(`group:${student.major}:${student.currentSemester}:${number}`);
      await validatedInsert(Group, { _id: groupId, term: active._id, major: student.major, semester: student.currentSemester, groupNumber: number,
        name: `QA ${student.major} ${student.currentSemester} ${number}`, published: true, courses: assignments });
    }
    // The normal assignment API replaces all this student's term registrations.
    // Update in place instead, preserving registration IDs and prior demo evidence.
    const groupId = ownedId(`group:${student.major}:${student.currentSemester}:31`);
    for (const code of state.selections[student.studentId]) {
      const offering = await Offering.findOne({ course: byCode(code)._id, term: active._id }).lean();
      await Registration.updateOne({ student: student._id, offering: offering._id }, { $set: {
        term: active._id, assignedSlots: state.slotIds[code][31], standardScheduleGroup: groupId, status: 'registered' },
      $setOnInsert: { _id: ownedId(`registration:${student.studentId}:${code}`) } }, { upsert: true, runValidators: true });
    }
    await User.updateOne({ _id: student._id }, { $set: { standardScheduleGroup: groupId, studyGroup: `QA ${student.major} ${student.currentSemester} 31`, scheduleStatus: 'Processed' } });
  }
  await reconcileOccupancy();
}

async function lifecycle() {
  // Real transitions capture genuine actor snapshots, timestamps, versions and reasons.
  for (const sid of ['64-20001', '64-20003', '64-20005', '64-20006', '64-20007', '64-20009', '64-20010']) {
    const student = byStudent(sid);
    const staff = actor(student);
    let draft = await Draft.findOne({ student: student._id }).lean();
    let context = await buildContext(student, draft, null);
    const validation = validateDraft(draft, context);
    if (!validation.valid) { state.blocked[sid] = validation.issues; await saveState(); continue; }
    const rounds = sid === '64-20001' ? 2 : 1;
    for (let round = 0; round < rounds; round += 1) {
      const key = `lifecycle:${sid}:${round}`;
      if (state.events[key]) continue;
      draft = await Draft.findOne({ student: student._id }).select('+lifecycleHistory').lean();
      const reason = `${tag} ${round === 0 ? 'Student requested a timetable review after the initial processing.' : 'Advisor is checking an alternative tutorial before final confirmation.'}`;
      // Recover after an interruption between the API write and the checkpoint.
      const already = draft.lifecycleHistory?.some((e) => e.action === 'reopened' && e.reason === reason && e.occurredAt >= state.startedAt);
      if (!already) {
        if (draft.status !== 'Processed') {
          await api(staff, 'post', `/api/students/${sid}/draft-schedule/ready`);
          await api(staff, 'post', `/api/students/${sid}/schedule-lifecycle`, { action: 'processed' });
        }
        await api(round ? coordinator() : staff, 'post', `/api/students/${sid}/schedule-lifecycle`, { action: 'reopened', reason });
      }
      state.events[key] = true;
      await saveState();
    }
    // Finish with a mixture of processed, reopened, and student-review states.
    if (['64-20005', '64-20007', '64-20010'].includes(sid)) {
      draft = await Draft.findOne({ student: student._id }).lean();
      if (draft.status !== 'Processed') {
        await api(staff, 'post', `/api/students/${sid}/draft-schedule/ready`);
        await api(staff, 'post', `/api/students/${sid}/schedule-lifecycle`, { action: 'processed' });
      }
    } else if (['64-20003', '64-20009'].includes(sid)) {
      await api(staff, 'post', `/api/students/${sid}/draft-schedule/ready`);
    }
  }
}

async function preferences() {
  const Preference = model('SchedulingPreference');
  for (const student of users.filter((u) => u.role === 'Advising Student')) {
    if (await Preference.exists({ student: student._id })) continue;
    await api(student, 'put', '/api/preferences/me', { items: [{ type: 'preferredDay', day: 'Sunday' },
      { type: 'avoidedTime', day: 'Thursday', start: '15:45', end: '17:15' }], note: `${tag} Prefer Sunday where capacity and mandatory subjects allow it.` });
  }
}

async function slotRequests() {
  const student = byStudent('64-20009');
  const draft = await Draft.findOne({ student: student._id }).lean();
  const course = draft.courses.find((c) => c.courseCode === 'EDPT 201') || draft.courses[0];
  const cases = [['rejected', 'Rejected'], ['withdrawn', 'Withdrawn'], ['pending', null]];
  for (const [key, decision] of cases) {
    const reason = `${tag} ${key}: please review the ${course.courseCode} session; keep the remaining components unchanged.`;
    let row = await SlotRequest.findOne({ student: student._id, reason }).lean();
    if (!row) {
      const result = await api(student, 'post', '/api/schedules/slot-change-requests', { courseCode: course.courseCode,
        currentSlotId: ID(course.assignedSlots[0]), preferenceNote: reason });
      row = result.body.request;
    }
    if (decision === 'Rejected' && row.status === 'Pending') await api(actor(student), 'patch', `/api/schedules/slot-change-requests/${ID(row)}/decision`, { decision, responseNote: `${tag} Keep the existing session to retain the agreed study pattern.` });
    if (decision === 'Withdrawn' && row.status === 'Pending') await api(student, 'patch', `/api/schedules/slot-change-requests/${ID(row)}/withdraw`);
  }
}

async function removalRequests() {
  for (const [sid, code, decision] of [['64-20005', 'MATH 501', null], ['64-20006', 'MATH 501', 'Approved'], ['64-20007', 'CSEN 701', 'Rejected']]) {
    const student = byStudent(sid);
    const reason = `${tag} ${decision || 'Pending'}: completed more than 157 credit hours; request review of ${code} under the recorded removal policy.`;
    let row = await Removal.findOne({ student: student._id, reason }).lean();
    if (!row) {
      const draft = await Draft.findOne({ student: student._id }).lean();
      if (draft.status === 'Processed') await api(actor(student), 'post', `/api/students/${sid}/schedule-lifecycle`, {
        action: 'reopened', reason: `${tag} Review the proposed ${code} mandatory removal before final processing.` });
      const offering = await Offering.findOne({ course: byCode(code)._id, term: active._id }).lean();
      await Registration.updateOne({ student: student._id, offering: offering._id, academicResult: null },
        { $set: { status: 'dropped', assignedSlots: [] } });
      row = (await api(actor(student), 'post', '/api/mandatory-course-removal-requests', { studentId: sid, courseCode: code,
        reasonType: 'Completed more than 157 hours', reason })).body.request;
    }
    if (decision && row.status === 'Pending') await api(coordinator(), 'patch', `/api/mandatory-course-removal-requests/${ID(row)}`, {
      decision, status: decision, responseNote: `${tag} ${decision === 'Approved' ? 'Credit-hour history reviewed; removal approved for this demonstration.' : 'Removal refused; retain the failed course in the schedule.'}` });
    if (decision === 'Rejected') {
      const draft = await Draft.findOne({ student: student._id }).lean();
      if (draft.status !== 'Processed') {
        await api(actor(student), 'post', `/api/students/${sid}/draft-schedule/ready`);
        await api(actor(student), 'post', `/api/students/${sid}/schedule-lifecycle`, { action: 'processed' });
      }
    }
  }
}

async function swapRequests() {
  for (const [sid, withdraw] of [['64-30001', false], ['64-30002', true]]) {
    const student = byStudent(sid);
    const Swap = model('ScheduleSwapRequest');
    const existing = await Swap.findOne({ student: student._id, createdAt: { $gte: state.startedAt } }).lean();
    if (existing) {
      if (withdraw && existing.status === 'Open') await api(student, 'patch', `/api/schedule-swaps/${ID(existing)}/withdraw`);
      continue;
    }
    const destination = ownedId(`group:${student.major}:${student.currentSemester}:32`);
    const response = await api(student, 'post', '/api/schedule-swaps', { desiredGroupIds: [ID(destination)] });
    if (withdraw) await api(student, 'patch', `/api/schedule-swaps/${ID(response.body.request)}/withdraw`);
  }
}

async function plansAndReminders() {
  state.graduationPlans = [];
  for (const advisor of users.filter((u) => u.role === 'Advisor')) {
    const result = await api(advisor, 'post', '/api/graduation-plans/mine/generate');
    state.graduationPlans.push({ advisor: advisor.email, results: result.body.results || result.body.students || result.body });
  }
  state.remindersCreated = await require('../src/services/advisingReminderService').sendAdvisingReminders();
  await saveState();
}

async function approvedSlotChange() {
  const student = byStudent('64-20003');
  const reason = `${tag} approved: move the first MATH 501 session to the available parallel group.`;
  let row = await SlotRequest.findOne({ student: student._id, reason }).lean();
  if (!row) {
    const draft = await Draft.findOne({ student: student._id }).lean();
    const entry = draft.courses.find((c) => c.courseCode === 'MATH 501');
    row = (await api(student, 'post', '/api/schedules/slot-change-requests', { courseCode: entry.courseCode,
      currentSlotId: ID(entry.assignedSlots[0]), preferenceNote: reason })).body.request;
  }
  if (row.status === 'Pending') {
    const detail = (await api(actor(student), 'get', `/api/schedules/slot-change-requests/${ID(row)}`)).body;
    const choice = detail.alternatives.find((s) => s.groupNumber === 34 && s.available);
    if (!choice) throw new Error('The planned parallel MATH 501 session is no longer available');
    await api(actor(student), 'patch', `/api/schedules/slot-change-requests/${ID(row)}/decision`, { decision: 'Approved', replacementSlotId: choice.id,
      responseNote: `${tag} Exact parallel session checked: no clash and a seat is available.` });
  }
  // The removal handler removes an unprocessed draft entry, but does not retire
  // a registration materialized by an earlier processing. Reconcile only that
  // now-removed demo enrolment; keep the original graded attempt and audit data.
  const nour = byStudent('64-20006');
  const draft = await Draft.findOne({ student: nour._id }).lean();
  const course = byCode('MATH 501');
  if (!draft.courses.some((c) => ID(c.course) === ID(course))) {
    const offering = await Offering.findOne({ course: course._id, term: active._id }).lean();
    await Registration.updateOne({ student: nour._id, offering: offering._id, academicResult: { $exists: false } }, { $set: { status: 'dropped', assignedSlots: [] } });
  }
  await reconcileOccupancy();
}

async function referenceAudit() {
  for (const file of await fs.readdir(path.join(__dirname, '../src/models'))) {
    if (file.endsWith('.js')) require(path.join(__dirname, '../src/models', file));
  }
  const current = new Map();
  const before = new Map();
  for (const Model of Object.values(mongoose.models)) {
    const name = Model.collection.name;
    current.set(name, await mongoose.connection.db.collection(name).find().toArray());
    try { before.set(name, (await fs.readFile(path.join(state.backupDirectory, `${name}.ndjson`), 'utf8')).split('\n').filter(Boolean).map((line) => EJSON.parse(line))); }
    catch (e) { if (e.code !== 'ENOENT') throw e; before.set(name, []); }
  }
  const valuesAt = (value, parts) => Array.isArray(value) ? value.flatMap((v) => valuesAt(v, parts))
    : parts.length ? value == null ? [] : valuesAt(value[parts[0]], parts.slice(1)) : value == null ? [] : [value];
  function broken(snapshot) {
    const result = new Map();
    for (const Model of Object.values(mongoose.models)) {
      const paths = [];
      const visit = (schema, prefix = '') => schema.eachPath((field, type) => {
        const name = `${prefix}${field}`;
        const ref = type.options?.ref || type.caster?.options?.ref;
        if (ref && mongoose.models[ref]) paths.push({ name, target: mongoose.models[ref].collection.name });
        if (type.schema) visit(type.schema, `${name}.`);
      });
      visit(Model.schema);
      for (const doc of snapshot.get(Model.collection.name) || []) for (const { name, target } of paths) {
        for (const value of valuesAt(doc, name.split('.'))) {
          if (!(snapshot.get(target) || []).some((targetDoc) => ID(targetDoc) === ID(value))) {
            const key = `${Model.collection.name}:${ID(doc)}:${name}:${ID(value)}`;
            result.set(key, { collection: Model.collection.name, path: name });
          }
        }
      }
    }
    return result;
  }
  const oldBroken = broken(before);
  const nowBroken = broken(current);
  const introduced = [...nowBroken].filter(([key]) => !oldBroken.has(key)).map(([, value]) => value);
  const legacy = {};
  for (const [key, value] of nowBroken) if (oldBroken.has(key)) {
    const group = `${value.collection}.${value.path}`;
    legacy[group] = (legacy[group] || 0) + 1;
  }
  return { introduced, legacy };
}

async function verify() {
  const checks = [];
  const check = (name, passed, detail) => checks.push({ name, passed: Boolean(passed), ...(detail === undefined ? {} : { detail }) });
  const currentUsers = await User.find().select('+password +tokenVersion').lean();
  const original = async (name) => (await fs.readFile(path.join(state.backupDirectory, `${name}.ndjson`), 'utf8')).split('\n').filter(Boolean).map((line) => EJSON.parse(line));
  check('No accounts added or removed', currentUsers.length === state.accounts.length);
  for (const before of state.accounts) {
    const now = currentUsers.find((u) => ID(u) === ID(before));
    check(`Account identity / password / role preserved: ${before.email}`, now && now.email === before.email && now.password === before.password && now.role === before.role && (now.tokenVersion || 0) === (before.tokenVersion || 0));
  }
  const originalUsers = await original('users');
  check('Existing identity, major, semester, assignment, activation and balances preserved', originalUsers.every((before) => {
    const now = currentUsers.find((u) => ID(u) === ID(before));
    return ['studentId', 'fullName', 'major', 'currentSemester', 'advisor', 'isActive', 'enrollmentStatus', 'walletBalance'].every((field) => field === 'advisor' ? ID(now[field]) === ID(before[field]) : now[field] === before[field]);
  }));
  for (const name of ['courses', 'calendarconnections', 'calendaroauthstates', 'calendaroperationlocks', 'wallettransactions', 'schedules']) {
    const before = await original(name);
    const after = await mongoose.connection.db.collection(name).find().toArray();
    const sorted = (rows) => rows.sort((a, b) => ID(a).localeCompare(ID(b)));
    check(`Unrelated collection preserved: ${name}`, EJSON.stringify(sorted(before)) === EJSON.stringify(sorted(after)));
  }
  const terms = new Map((await Term.find().lean()).map((t) => [ID(t), t]));
  const offerings = new Map((await Offering.find().lean()).map((o) => [ID(o), o]));
  const catalog = new Map(courses.map((c) => [ID(c), c]));
  const registrations = await Registration.find().lean();
  check('Every original registration retained', state.originalRegistrations.every((r) => registrations.some((n) => ID(n) === ID(r))));
  check('Every original grade and outcome preserved', state.originalRegistrations.filter((r) => r.academicResult).every((r) => {
    const now = registrations.find((n) => ID(n) === ID(r));
    return now?.grade === r.grade && now?.academicResult === r.academicResult;
  }));
  check('All registration student/course/offering/term references exist', registrations.every((r) => currentUsers.some((u) => ID(u) === ID(r.student)) && offerings.has(ID(r.offering)) && terms.has(ID(r.term)) && catalog.has(ID(offerings.get(ID(r.offering))?.course)) && ID(offerings.get(ID(r.offering)).term) === ID(r.term)));
  for (const student of currentUsers.filter((u) => u.studentId)) {
    const regs = await Registration.find({ student: student._id }).populate({ path: 'offering', populate: { path: 'course' } }).populate('term').lean();
    const calculated = calculateGpa(regs);
    const gpa = typeof calculated === 'number' ? calculated : calculated.gpa;
    check(`GPA agrees with grades: ${student.studentId}`, gpa === student.gpa);
    check(`Historical courses respect offering seasons: ${student.studentId}`, regs.filter((r) => r.academicResult).every((r) => !r.offering.course.offeringSeason.length || r.offering.course.offeringSeason.includes(r.term.name)));
    if (student.role === 'Advising Student') {
      const draft = await Draft.findOne({ student: student._id }).select('+lifecycleHistory').lean();
      const context = await buildContext(student, draft, null);
      const validation = validateDraft(draft, context);
      check(`Draft business rules: ${student.studentId}`, validation.valid, validation.issues);
      const previous = state.originalDrafts.find((d) => ID(d.student) === ID(student));
      check(`Original lifecycle history retained: ${student.studentId}`, (previous?.lifecycleHistory || []).every((e) => draft.lifecycleHistory.some((n) => ID(e) === ID(n) && EJSON.stringify(e) === EJSON.stringify(n))));
    }
  }
  const h = await api(coordinator(), 'get', '/api/schedule-history');
  check('History supports pagination', h.body.total > 20, h.body.total);
  check('New lifecycle entries include captured identity, version and reopening reason', h.body.entries.filter((e) => !e.legacy && new Date(e.occurredAt) >= state.startedAt)
    .every((e) => e.studentId && e.staff?.fullName && e.staff?.email?.endsWith('@guc.edu.eg') && e.staff?.role && e.scheduleVersion >= 1 && (e.action !== 'reopened' || e.reason)));
  check('Administrator can read global history', (await api(users.find((u) => u.role === 'Administrator'), 'get', '/api/schedule-history')).status === 200);
  const filter = await api(coordinator(), 'get', '/api/schedule-history?action=reopened&search=laila');
  check('Action and staff search agree', filter.body.entries.length > 0 && filter.body.entries.every((e) => e.action === 'reopened' && /laila/i.test(e.staff.fullName)));
  const csv = await api(coordinator(), 'get', '/api/schedule-history/export?action=reopened&search=laila');
  const exportedRows = csv.text.trim().split(/\r?\n/).slice(1);
  check('Filtered CSV returned', /text\/csv/.test(csv.headers['content-type']) && exportedRows.length === filter.body.total
    && exportedRows.length > 0 && exportedRows.every((row) => row.includes(',"Reopened",') && row.includes('laila.mansour@guc.edu.eg')));
  const today = new Date().toISOString().slice(0, 10);
  const dated = await api(coordinator(), 'get', `/api/schedule-history?from=${today}&to=${today}`);
  check('Inclusive UTC date filter returns only today', dated.body.entries.length > 0 && dated.body.entries.every((e) => e.occurredAt.startsWith(today)));
  const searched = await api(coordinator(), 'get', '/api/schedule-history?search=64-20001');
  check('Student ID history search', searched.body.entries.length > 0 && searched.body.entries.every((e) => e.studentId === '64-20001'));
  const specific = await api(coordinator(), 'get', `/api/schedule-history/student/${ID(byStudent('64-20001'))}`);
  check('Student-specific history is scoped', specific.body.entries.length > 0 && specific.body.entries.every((e) => e.studentId === '64-20001'));
  const reminder = await api(coordinator(), 'get', '/api/advising-reminders');
  check('Coordinator has a current unread reminder', reminder.body?.openCount > 0 && reminder.body?.daysRemaining <= 7);
  const advisor = users.find((u) => u.role === 'Advisor');
  check('Advisors cannot access global history', (await api(advisor, 'get', '/api/schedule-history', null, [403])).status === 403);
  const other = users.find((u) => u.role === 'Advising Student' && ID(u.advisor) !== ID(advisor));
  check('Advisor cannot read another advisor draft', (await api(advisor, 'get', `/api/students/${other.studentId}/draft-schedule`, null, [404])).status === 404);
  const dashboard = await api(coordinator(), 'get', '/api/pending-work');
  check('Coordinator pending-work API loads', dashboard.status === 200);
  check('Student cannot read pending-work dashboard', (await api(byStudent('64-20009'), 'get', '/api/pending-work', null, [403])).status === 403);
  const pending = await SlotRequest.findOne({ student: byStudent('64-20009')._id, status: 'Pending', reason: { $regex: '^\\[Manual QA v1\\]' } }).lean();
  if (pending) {
    const details = (await api(actor(byStudent('64-20009')), 'get', `/api/schedules/slot-change-requests/${ID(pending)}`)).body;
    check('Slot decision has a real full alternative', details.alternatives.some((s) => s.groupNumber === 39 && s.remainingSeats === 0 && !s.available));
    check('Slot decision has a valid alternative', details.alternatives.some((s) => s.groupNumber === 34 && s.available));
    const otherStudent = byStudent('64-20003');
    check('Student cannot read another student request', (await api(otherStudent, 'get', `/api/schedules/slot-change-requests/${ID(pending)}`, null, [404])).status === 404);
  }
  for (const student of currentUsers.filter((u) => u.studentId)) {
    const schedule = await api(student, 'get', '/api/schedules/me');
    check(`Own schedule API: ${student.studentId}`, schedule.status === 200);
    if (student.role === 'Advising Student') {
      const draft = await Draft.findOne({ student: student._id }).lean();
      const visible = ['Ready for Student Review', 'Processed'].includes(draft.status);
      check(`Draft visibility follows workflow: ${student.studentId}`, visible ? schedule.body.courses.length > 0 : schedule.body.courses.length === 0);
      const requests = (await api(student, 'get', '/api/schedules/slot-change-requests')).body.requests;
      check(`Slot-request list is private: ${student.studentId}`, requests.every((r) => ID(r.student) === ID(student)));
    }
    const bad = await api(student, 'get', `/api/schedules/student/${ID(byStudent(student.studentId === '64-20001' ? '64-20002' : '64-20001'))}`, null, [403]);
    check(`Student cannot read another schedule: ${student.studentId}`, bad.status === 403);
    const otherId = ID(byStudent(student.studentId === '64-20001' ? '64-20002' : '64-20001'));
    check(`Student cannot read another transcript: ${student.studentId}`, (await api(student, 'get', `/api/transcripts/years?student=${otherId}`, null, [403])).status === 403);
  }
  const summary = { database: mongoose.connection.db.databaseName, verifiedAt: new Date(), checks,
    counts: Object.fromEntries(await Promise.all(['users', 'terms', 'courseofferings', 'courseregistrations', 'advisingscheduledrafts', 'standardschedulegroups', 'scheduleswaprequests', 'slotchangerequests', 'mandatorycourseremovalrequests', 'graduationplans', 'notifications'].map(async (name) => [name, await mongoose.connection.db.collection(name).countDocuments()]))),
    scenarios: await Draft.find().select('student status scheduleVersion courses.courseCode term').populate('student', 'studentId fullName email').lean() };
  summary.references = await referenceAudit();
  check('No new broken schema references introduced', summary.references.introduced.length === 0, summary.references.introduced);
  await fs.writeFile(path.join(outputDir, 'verification.json'), EJSON.stringify(summary, { relaxed: true }, 2), { mode: 0o600 });
  console.log(JSON.stringify({ database: summary.database, passed: checks.filter((c) => c.passed).length, failed: checks.filter((c) => !c.passed).map((c) => ({ name: c.name, detail: c.detail })), counts: summary.counts, legacyReferences: summary.references.legacy }, null, 2));
  if (checks.some((c) => !c.passed)) process.exitCode = 1;
  return summary;
}

async function main() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required; no fallback database will be used');
  if ((flag('--apply') || flag('--verify')) && !process.env.JWT_SECRET?.trim()) throw new Error('JWT_SECRET must be configured before authenticated data preparation');
  const relativeOutput = path.relative(path.resolve(__dirname, '../..'), outputDir);
  if (!relativeOutput || (!relativeOutput.startsWith(`..${path.sep}`) && relativeOutput !== '..' && !path.isAbsolute(relativeOutput))) {
    throw new Error('Private backups and journals must be stored outside the project directory');
  }
  mongoose.set('autoIndex', false);
  mongoose.set('autoCreate', false);
  await mongoose.connect(process.env.MONGO_URI, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 20000 });
  users = await User.find().select('+password +tokenVersion').lean();
  courses = await Course.find().lean();
  for (const term of await Term.find().lean()) termCache.set(`${term.name}:${term.academicYear}`, term);
  for (const offering of await Offering.find().lean()) offeringCache.set(`${ID(offering.course)}:${ID(offering.term)}`, offering);
  active = await Term.findOne({ termStart: { $lte: new Date() }, termEnd: { $gte: new Date() } }).sort({ termStart: -1 }).lean();
  if (!active) throw new Error('No current term; prepare the term through the application first');
  try { state = EJSON.parse(await fs.readFile(stateFile, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  if (!flag('--apply') && !flag('--verify')) {
    console.log(JSON.stringify({ database: mongoose.connection.db.databaseName, accounts: users.length, students: users.filter((u) => u.studentId).length,
      newAccounts: 0, term: `${active.name} ${active.academicYear}`, changes: ['Back up all collections', 'Reconcile demonstration academic histories, GPA and current courses',
        'Append complete clash-free groups 31–33, preserve existing slots', 'Prepare existing student drafts and normal schedules', 'Run actual review/processing/reopening/request services',
        'Generate graduation plans and in-app reminders'], resumeAvailable: Boolean(state) }, null, 2));
    return;
  }
  if (flag('--verify')) {
    if (!state) throw new Error('No population state found in this output directory');
    await verify(); return;
  }
  if (!state) {
    const backupDirectory = await backup();
    state = { version: 1, database: mongoose.connection.db.databaseName, configurationFingerprint: crypto.createHash('sha256').update(process.env.MONGO_URI).digest('hex'), startedAt: new Date(), backupDirectory,
      accounts: users.map(({ _id, email, password, role, tokenVersion }) => ({ _id, email, password, role, tokenVersion })),
      originalRegistrations: await Registration.find().lean(), originalDrafts: await Draft.find().select('+lifecycleHistory').lean(), completed: [], events: {}, blocked: {} };
    await saveState();
  }
  if (state.database !== mongoose.connection.db.databaseName) throw new Error('Population journal belongs to another database');
  const configurationFingerprint = crypto.createHash('sha256').update(process.env.MONGO_URI).digest('hex');
  if (state.configurationFingerprint && state.configurationFingerprint !== configurationFingerprint) throw new Error('The database configuration differs from this population journal');
  if (!state.accounts.every((before) => users.some((now) => ID(now) === ID(before) && now.email === before.email && now.role === before.role))) {
    throw new Error('The existing accounts differ from this population journal; no preparation phase was run');
  }
  if (!state.configurationFingerprint) { state.configurationFingerprint = configurationFingerprint; await saveState(); }
  if (!state.finishedAt) {
    await checkpoint('academic history', academicHistory);
    await checkpoint('current term and offerings', async () => {
      const deadline = new Date(state.startedAt.getTime() + 5 * 86400000); deadline.setUTCHours(23, 59, 0, 0);
      await Term.updateOne({ _id: active._id }, { $set: { advisingDeadline: deadline, swapDeadline: deadline } }, { runValidators: true });
      active = await Term.findById(active._id).lean();
      await ensureTerm('Spring', Number(active.academicYear.slice(0, 4)));
      await ensureTerm('Summer', Number(active.academicYear.slice(0, 4)));
      await ensureTerm('Winter', Number(active.academicYear.slice(0, 4)) + 1);
      for (const student of users.filter((u) => u.role === 'Advising Student')) await Registration.updateMany({ student: student._id, term: active._id, academicResult: { $exists: false } }, { $set: { status: 'dropped', assignedSlots: [] } });
      state.selections = await courseSelections();
    });
    await checkpoint('complete timetable groups', timetables);
    await checkpoint('advising drafts', drafts);
    await checkpoint('normal schedules', normalGroups);
    await checkpoint('processing and reopening history', lifecycle);
    await checkpoint('preferences', preferences);
    await checkpoint('slot-change requests', slotRequests);
    await checkpoint('mandatory-course removal requests', removalRequests);
    await checkpoint('normal swap requests', swapRequests);
    await checkpoint('graduation plans and reminders', plansAndReminders);
    await reconcileOccupancy();
    state.finishedAt = new Date(); await saveState();
  }
  await checkpoint('approved slot change and removal reconciliation', approvedSlotChange);
  await verify();
}

if (require.main === module) main().catch((error) => {
  console.error('Data preparation stopped:', String(error.message).replace(/mongodb[^\s]*/gi, '[redacted]'));
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());

module.exports = { colorSessions };
