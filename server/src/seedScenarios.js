// Sprint 2 test data: drafts, slot changes, extra hours, removals, graduation plans, exit exams and
// swaps. Everything goes through the app's own API, signed in as the right person, so the records,
// notifications and history are exactly what the real pages produce. Only steps that need the
// Stripe gateway or the passing of time (a failed card payment, an expired swap) are written directly.
const jwt = require('jsonwebtoken');

// Opening wallet balances (EGP), recorded as a top-up so the wallet history explains them.
const WALLET_TOP_UPS = { '64-20002': 6000, '64-20013': 6000, '64-20016': 200, '64-20020': 6000, '64-20030': 6000 };

const NOTE = 'Prepared with the student during advising.';
const toMinutes = (time) => { const [h, m] = time.split(':').map(Number); return h * 60 + m; };
const overlaps = (a, b) => a.day === b.day && toMinutes(a.startTime) < toMinutes(b.endTime) && toMinutes(b.startTime) < toMinutes(a.endTime);

// One lecture/tutorial/lab group per course with no clash between courses (backtracking).
function clashFreeSlots(courses) {
  const options = courses.map((course) => {
    const groups = [...new Set(course.slots.map((s) => s.groupNumber))].sort((a, b) => a - b);
    const byGroup = groups.map((g) => course.slots.filter((s) => s.groupNumber === g && s.remainingCapacity > 0));
    // Different session types may come from different groups, so also try mixing them.
    const types = [...new Set(course.slots.map((s) => s.type))];
    const mixed = [];
    const build = (i, picked) => {
      if (i === types.length) { mixed.push(picked); return; }
      for (const g of groups) {
        const sessions = course.slots.filter((s) => s.type === types[i] && s.groupNumber === g && s.remainingCapacity > 0);
        if (sessions.length && !sessions.some((s) => picked.some((p) => overlaps(p, s)))) build(i + 1, [...picked, ...sessions]);
      }
    };
    build(0, []);
    return [...byGroup.filter((list) => types.every((t) => list.some((s) => s.type === t))), ...mixed];
  });
  const chosen = [];
  const solve = (i) => {
    if (i === courses.length) return true;
    for (const option of options[i]) {
      if (option.some((s) => chosen.flat().some((c) => overlaps(c, s)))) continue;
      chosen.push(option);
      if (solve(i + 1)) return true;
      chosen.pop();
    }
    return false;
  };
  return solve(0) ? courses.map((course, i) => ({ courseCode: course.courseCode, slotIds: chosen[i].map((s) => String(s.id)) })) : null;
}

async function buildScenarios({ mongoose }) {
  if (mongoose.connection.readyState !== 1) return null; // unit tests mock the models
  const User = require('./models/User');
  const WalletTransaction = require('./models/WalletTransaction');
  const ExtraHoursRequest = require('./models/ExtraHoursRequest');
  const FinancialRecord = require('./models/FinancialRecord');
  const ScheduleSwapRequest = require('./models/ScheduleSwapRequest');
  const StandardScheduleGroup = require('./models/StandardScheduleGroup');

  // No real emails while seeding; a JWT secret is only needed for these in-process calls.
  const saved = {};
  for (const key of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASSWORD', 'EMAIL_FROM', 'SMTP_SECURE', 'JWT_SECRET']) saved[key] = process.env[key];
  for (const key of ['SMTP_HOST', 'SMTP_PORT', 'SMTP_USER', 'SMTP_PASSWORD', 'EMAIL_FROM', 'SMTP_SECURE']) process.env[key] = '';
  if (!process.env.JWT_SECRET) process.env.JWT_SECRET = `seed-${Date.now()}-${Math.random()}`;
  const warn = console.warn; const log = console.log;
  console.warn = () => {};

  const app = require('./app');
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api`;
  const done = [];
  try {
    const people = new Map((await User.find().lean()).map((u) => [u.studentId || u.email, u]));
    const who = (key) => { const u = people.get(key); if (!u) throw new Error(`Seed scenario: no account ${key}`); return u; };
    const as = (key) => {
      const user = who(key);
      const token = jwt.sign({ id: user._id, tokenVersion: user.tokenVersion || 0 }, process.env.JWT_SECRET, { expiresIn: '30m' });
      return async (method, path, body) => {
        const res = await fetch(base + path, { method, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(`Seed scenario ${method} ${path} as ${key}: ${res.status} ${data.message || ''} ${JSON.stringify(data.errors || data.issues || '')}`);
        return data;
      };
    };
    const coordinator = as('coordinator@guc.edu.eg');
    const advisorOf = (sid) => as([...people.values()].find((u) => String(u._id) === String(who(sid).advisor)).email);
    const idOf = (sid) => String(who(sid)._id);

    // --- Advising schedules (reqs 62-82) ---
    const draftOf = (sid) => advisorOf(sid)('GET', `/students/${idOf(sid)}/draft-schedule`);
    async function openDraft(sid, { mandatory = true } = {}) {
      const call = advisorOf(sid);
      await call('POST', `/students/${idOf(sid)}/open-draft-schedule`);
      const view = await draftOf(sid);
      if (mandatory) {
        await call('PUT', `/students/${idOf(sid)}/draft-schedule/mandatory-courses`, {
          courseCodes: view.mandatoryCourses.filter((c) => c.offeredInTerm !== false).map((c) => c.code),
        });
      }
      return view;
    }
    // Fills the draft with eligible courses up to the allowance (leaving `spare` hours free) and assigns slots.
    async function fillDraft(sid, { spare = 0, maxCourses = 6, slots = true } = {}) {
      const call = advisorOf(sid);
      let view = await draftOf(sid);
      let hours = view.hours.selected || 0;
      const limit = (view.hours.limit ?? view.hours.allowed ?? 0) - spare;
      for (const course of view.eligibleCourses.filter((c) => !c.inDraft)) {
        if ((view.draft.courses.length >= maxCourses) || hours + course.creditHours > limit) continue;
        try {
          await call('POST', `/students/${idOf(sid)}/draft-schedule/courses`, { courseCode: course.code });
        } catch { continue; }
        view = await draftOf(sid);
        if (!clashFreeSlots(view.draft.courses)) {
          await call('DELETE', `/students/${idOf(sid)}/draft-schedule/courses/${encodeURIComponent(course.code)}`);
          view = await draftOf(sid);
          continue;
        }
        hours += course.creditHours;
        if (view.draft.courses.length >= maxCourses) break;
      }
      if (slots) await assignSlots(sid);
      return draftOf(sid);
    }
    async function assignSlots(sid) {
      const view = await draftOf(sid);
      const assignments = clashFreeSlots(view.draft.courses);
      if (!assignments) throw new Error(`Seed scenario: no clash-free timetable for ${sid}`);
      await advisorOf(sid)('PUT', `/students/${idOf(sid)}/draft-schedule/slots`, { assignments });
    }
    const save = (sid, note = NOTE) => advisorOf(sid)('PUT', `/students/${idOf(sid)}/draft-schedule/save`, { note });
    const ready = (sid) => advisorOf(sid)('POST', `/students/${idOf(sid)}/draft-schedule/ready`).catch(async (error) => {
      const view = await draftOf(sid);
      throw new Error(`${error.message} ${view.validation.issues.map((issue) => issue.message).join(' ')}`);
    });
    const lifecycle = (sid, body, call = advisorOf(sid)) => call('POST', `/students/${idOf(sid)}/schedule-lifecycle`, body);
    const fullSchedule = async (sid, options) => { await openDraft(sid); await fillDraft(sid, options); await save(sid); };

    // --- Extra hours (reqs 83-97) ---
    async function requestExtraHours(sid, note = 'Needs one more course to stay on track for graduation.') {
      const call = advisorOf(sid);
      const options = await call('GET', `/extra-hours-requests/options/${idOf(sid)}`);
      const inDraft = new Set(((await draftOf(sid)).draft?.courses || []).map((c) => c.courseCode));
      const course = options.courses.find((c) => !inDraft.has(c.code) && c.creditHours <= 6);
      if (!course) throw new Error(`Seed scenario: no extra-hours course for ${sid}`);
      const { request } = await call('POST', '/extra-hours-requests', { studentId: idOf(sid), items: [{ courseCode: course.code, hours: Math.min(course.creditHours, options.rules?.maxExtraNotGraduating || 3) }], note });
      return request;
    }
    const decideExtraHours = (request, decision, note) => coordinator('POST', `/extra-hours-requests/${request._id || request.id}/decision`, { decision, note });
    const reqId = (request) => request._id || request.id;

    // --- Slot changes (reqs 40-48) ---
    async function slotChange(sid, nth, preferenceNote) {
      const student = as(sid);
      const ctx = await student('GET', '/schedules/slot-change-context');
      const slots = ctx.courses.flatMap((c) => c.slots.map((s) => ({ ...s, code: c.code }))).filter((s) => !s.pendingRequest && s.options.length);
      const slot = slots[nth % slots.length];
      if (!slot) throw new Error(`Seed scenario: no slot to change for ${sid}`);
      const body = { courseCode: slot.code, currentSlotId: String(slot.id || slot._id), requestedSlotId: String(slot.options[0].id || slot.options[0]._id), preferenceNote };
      const { request } = await student('POST', '/schedules/slot-change-requests', body);
      return { request, body };
    }
    const decideSlot = (sid, { request, body }, decision, responseNote) => advisorOf(sid)('PATCH', `/schedules/slot-change-requests/${request._id || request.id}/decision`,
      { decision, responseNote, ...(decision === 'Approved' ? { replacementSlotId: body.requestedSlotId } : {}) });

    // --- Graduation plans (reqs 103-115) ---
    async function plan(sid, { leaveUnassigned = null, submit = false } = {}) {
      const call = advisorOf(sid);
      const { plan: created } = await call('POST', `/graduation-plans/${idOf(sid)}/generate`);
      // Each course goes in the first of the next three terms that offers it and has room.
      const used = created.terms.map(() => 0);
      const assignments = [];
      for (const course of [...created.unassignedCourses].sort((a, b) => b.creditHours - a.creditHours)) {
        const index = course.code === leaveUnassigned ? -1 : created.terms.findIndex((term, i) => (course.offeringSeasons || []).includes(term.name)
          && used[i] + course.creditHours <= term.creditHourLimit);
        if (index >= 0) used[index] += course.creditHours;
        // An empty term key leaves the course unassigned (req 106).
        assignments.push({ courseCode: course.code, termKey: index < 0 ? '' : `${created.terms[index].academicYear}:${created.terms[index].name}` });
      }
      await call('PUT', `/graduation-plans/${idOf(sid)}`, { status: 'Draft', assignments });
      if (submit) await call('PUT', `/graduation-plans/${idOf(sid)}`, { status: 'Submitted', assignments });
      return created;
    }
    const decidePlan = (sid, status, responseNote) => coordinator('PATCH', `/graduation-plans/${idOf(sid)}`, { graduationPlanDecision: { status, responseNote } });
    const exitExam = (sid, courseCode) => advisorOf(sid)('POST', `/graduation-plans/${idOf(sid)}/exit-exam`, {
      action: 'request', courseCode, reason: `${courseCode} is offered only in Winter, after the student's last planned term, so it cannot be repeated before graduation.`,
    });
    const decideExitExam = async (sid, status, responseNote) => {
      const exitExamRequest = await require('./models/ExitExamRequest').findOne({ student: idOf(sid), status: 'Pending' }).lean();
      return coordinator('PATCH', `/graduation-plans/${idOf(sid)}`, { exitExamRequestDecision: { requestId: exitExamRequest._id, status, responseNote } });
    };

    // --- Mandatory-course removals (reqs 64-69) ---
    const removal = (sid, courseCode, reasonType, reason, relatedCourseCode = '') => advisorOf(sid)('POST', '/mandatory-course-removal-requests',
      { studentId: idOf(sid), courseCode, reasonType, relatedCourseCode, reason });
    const decideRemoval = (request, status, responseNote) => coordinator('PATCH', `/mandatory-course-removal-requests/${request._id || request.request?._id}`, { status, responseNote });

    // Wallet opening balances
    for (const [sid, amount] of Object.entries(WALLET_TOP_UPS)) {
      await WalletTransaction.create({ student: who(sid)._id, type: 'top_up', amount, balanceAfter: amount, reference: 'Opening wallet balance' });
      await User.updateOne({ _id: who(sid)._id }, { $set: { walletBalance: amount } });
    }

    // ===== Dr. Laila Mansour =====
    // Omar: ready for review, with one slot change of every outcome (40-48); two probation semesters (118).
    await fullSchedule('64-20001'); await ready('64-20001');
    await decideSlot('64-20001', await slotChange('64-20001', 0, 'I work on Tuesday mornings.'), 'Approved', 'Moved you to the later group.');
    await decideSlot('64-20001', await slotChange('64-20001', 1, 'I would like a later tutorial.'), 'Rejected', 'That group clashes with your lab.');
    const omarWithdrawn = await slotChange('64-20001', 2, 'Changed my mind later.');
    await as('64-20001')('PATCH', `/schedules/slot-change-requests/${omarWithdrawn.request._id || omarWithdrawn.request.id}/withdraw`);
    await slotChange('64-20001', 3, 'Please move me to a group closer to my other sessions.');
    done.push('64-20001 ready for review: slot changes approved, rejected, withdrawn and one pending');
    // Nour: unfinished draft with a pending extra-hours request; submitted graduation plan.
    await openDraft('64-20006'); await fillDraft('64-20006', { spare: 4, maxCourses: 2 }); await save('64-20006', 'Waiting for the extra-hours decision.');
    await requestExtraHours('64-20006');
    await plan('64-20006', { submit: true });
    done.push('64-20006 draft, extra hours pending, graduation plan submitted');
    // Yara: processed (ready to reopen). Adham: no schedule yet, so CSEN 701 stays his only failed course; exit exam pending.
    await fullSchedule('64-20011'); await ready('64-20011'); await lifecycle('64-20011', { action: 'processed' });
    await plan('64-20012', { leaveUnassigned: 'CSEN 701' }); await exitExam('64-20012', 'CSEN 701');
    done.push('64-20011 processed; 64-20012 not started, exit exam pending');

    // ===== Dr. Khaled Nasr =====
    // Salma: extra hours paid from the wallet, then processed.
    await openDraft('64-20002'); await fillDraft('64-20002', { spare: 6, maxCourses: 3, slots: false });
    let request = await requestExtraHours('64-20002');
    await decideExtraHours(request, 'Approved', 'Eligibility confirmed.');
    await as('64-20002')('POST', `/extra-hours-requests/${reqId(request)}/settle/wallet`, { confirm: true });
    await assignSlots('64-20002'); await save('64-20002'); await ready('64-20002'); await lifecycle('64-20002', { action: 'processed' });
    done.push('64-20002 extra hours paid by wallet, processed');
    // Karim: reopened schedule; accepted graduation plan.
    await fullSchedule('64-20007'); await ready('64-20007'); await lifecycle('64-20007', { action: 'processed' });
    await lifecycle('64-20007', { action: 'reopened', reason: 'The student asked to swap an elective after processing.' });
    await plan('64-20007', { submit: true }); await decidePlan('64-20007', 'Accepted', 'The plan meets every graduation requirement.');
    done.push('64-20007 reopened, graduation plan accepted');
    // Malak: removal pending; approved extra hours awaiting her payment choice (enough wallet).
    await removal('64-20013', 'CSEN 701', 'First makeup eligibility', 'The student is eligible for the first makeup exam of this course.');
    await openDraft('64-20013'); await fillDraft('64-20013', { spare: 6 }); await save('64-20013');
    request = await requestExtraHours('64-20013');
    await decideExtraHours(request, 'Approved', 'Eligibility confirmed.');
    done.push('64-20013 removal pending, extra hours approved (wallet covers it); 64-20014 not started, no plan');
    // Salah: a second pending exit exam, so one can be approved and one rejected.
    await plan('64-20024', { leaveUnassigned: 'CSEN 701' }); await exitExam('64-20024', 'CSEN 701');
    done.push('64-20024 exit exam pending');

    // ===== Dr. Heba Fawzy =====
    await fullSchedule('64-20003'); await ready('64-20003');
    await slotChange('64-20003', 0, 'The lab is too late in the day for me.');
    await fullSchedule('64-20008'); await ready('64-20008'); await lifecycle('64-20008', { action: 'processed' });
    done.push('64-20003 ready for review, slot change pending; 64-20008 processed');
    // Lina: exit exam approved; deferred extra hours.
    await plan('64-20015', { leaveUnassigned: 'CSEN 701' }); await exitExam('64-20015', 'CSEN 701');
    await decideExitExam('64-20015', 'Approved', 'Approved: the course is not offered again before graduation.');
    await openDraft('64-20015'); await fillDraft('64-20015', { spare: 6 }); await save('64-20015');
    request = await requestExtraHours('64-20015');
    await decideExtraHours(request, 'Approved', 'Eligibility confirmed.');
    await as('64-20015')('POST', `/extra-hours-requests/${reqId(request)}/settle/installment`, { confirm: true });
    const [deferred] = await as('64-20015')('GET', '/financial-records/mine').then((r) => (r.records || r.items || []).filter((x) => x.status === 'Outstanding'));
    await as('64-20015')('POST', `/extra-hours-requests/records/${deferred.id || deferred._id}/reversal-request`, { reason: 'I will take this course next term instead.' });
    done.push('64-20015 exit exam approved, extra hours deferred, cancellation requested');
    // Tarek: approved extra hours awaiting his choice, wallet too low (gateway or installment).
    await openDraft('64-20016'); await fillDraft('64-20016', { spare: 6 }); await save('64-20016');
    request = await requestExtraHours('64-20016');
    await decideExtraHours(request, 'Approved', 'Eligibility confirmed.');
    done.push('64-20016 extra hours approved, wallet too low');

    // ===== Dr. Tamer Sobhy =====
    await openDraft('64-20009'); await fillDraft('64-20009', { maxCourses: 3, slots: false }); await save('64-20009', 'Still choosing the lab groups with the student.');
    done.push('64-20009 draft saved with a note');
    // Nada: approved removal; extra hours whose card payment failed (93).
    const nadaRemoval = await removal('64-20017', 'CSEN 701', 'Completed more than 157 hours', 'The student has completed more than 157 credit hours.');
    await decideRemoval(nadaRemoval, 'Approved', 'Approved after checking the transcript.');
    await openDraft('64-20017'); await fillDraft('64-20017', { spare: 6 }); await save('64-20017');
    request = await requestExtraHours('64-20017');
    await decideExtraHours(request, 'Approved', 'Eligibility confirmed.');
    const nadaRequest = await ExtraHoursRequest.findById(reqId(request));
    const failedAt = new Date();
    await FinancialRecord.create({ request: nadaRequest._id, requestCode: nadaRequest.code, student: nadaRequest.student, option: 'Pay now', method: 'Gateway',
      amount: nadaRequest.totalCost, status: 'Failed', failedAt, gatewayReference: 'cs_test_declined' });
    await ExtraHoursRequest.updateOne({ _id: nadaRequest._id }, { $set: { 'settlement.option': 'Pay now', 'settlement.status': 'Failed' },
      $push: { history: { action: 'Failed', by: nadaRequest.student, note: 'The card payment did not go through. You can try again.', at: failedAt } } });
    done.push('64-20017 removal approved, card payment failed');
    // Karma: draft graduation plan; one rejected and one withdrawn extra-hours request.
    await plan('64-20018');
    await openDraft('64-20018'); await fillDraft('64-20018', { spare: 6 }); await save('64-20018');
    await decideExtraHours(await requestExtraHours('64-20018'), 'Rejected', 'The requested course is not needed for graduation this year.');
    await advisorOf('64-20018')('POST', `/extra-hours-requests/${reqId(await requestExtraHours('64-20018', 'Asked by mistake.'))}/withdraw`, { note: 'Requested by mistake.' });
    await requestExtraHours('64-20018', 'Needs the course to graduate on time.');
    done.push('64-20018 graduation plan draft, extra hours rejected, withdrawn and one pending');
    // Sherif: rejected removal, then a processed schedule.
    const sherifRemoval = await removal('64-20019', 'EDPT 201', 'Second makeup eligibility', 'The student qualifies for the second makeup exam.');
    await decideRemoval(sherifRemoval, 'Rejected', 'The makeup exam does not replace the course.');
    await fullSchedule('64-20019'); await ready('64-20019'); await lifecycle('64-20019', { action: 'processed' });
    await lifecycle('64-20019', { action: 'reopened', reason: 'A lab group changed after processing.' });
    await ready('64-20019'); await lifecycle('64-20019', { action: 'processed' }, coordinator);
    done.push('64-20019 removal rejected, processed, reopened and processed again by the Coordinator');

    // ===== Dr. Dina Ragab =====
    await openDraft('64-20005'); await fillDraft('64-20005', { spare: 6 }); await save('64-20005');
    await requestExtraHours('64-20005');
    await plan('64-20005', { submit: true });
    done.push('64-20005 extra hours pending, graduation plan submitted');
    await fullSchedule('64-20010'); await ready('64-20010');
    await plan('64-20010', { submit: true }); await decidePlan('64-20010', 'Rejected', 'Move one course out of the overloaded Spring term.');
    await slotChange('64-20010', 0, 'The tutorial clashes with my part-time job.');
    done.push('64-20010 ready for review, slot change pending, graduation plan rejected');
    // Rania: paid from the wallet, then asked for a refund (102).
    await openDraft('64-20020'); await fillDraft('64-20020', { spare: 6, maxCourses: 3, slots: false });
    request = await requestExtraHours('64-20020');
    await decideExtraHours(request, 'Approved', 'Eligibility confirmed.');
    await as('64-20020')('POST', `/extra-hours-requests/${reqId(request)}/settle/wallet`, { confirm: true });
    await assignSlots('64-20020'); await save('64-20020'); await ready('64-20020');
    const [paid] = await as('64-20020')('GET', '/financial-records/mine').then((r) => (r.records || r.items || []).filter((x) => x.status === 'Paid'));
    await as('64-20020')('POST', `/extra-hours-requests/records/${paid.id || paid._id}/reversal-request`, { reason: 'The extra course was cancelled by the department.' });
    await lifecycle('64-20020', { action: 'processed' }, coordinator);
    done.push('64-20020 extra hours paid, refund requested, processed by the Coordinator');
    await removal('64-20021', 'MATH 501', 'Restricted course pair', 'This course cannot be taken together with the student\'s other mandatory course.', 'MATH 401');
    done.push('64-20021 removal pending, not started');
    await plan('64-20023', { leaveUnassigned: 'CSEN 701' }); await exitExam('64-20023', 'CSEN 701');
    await decideExitExam('64-20023', 'Rejected', 'The course can be planned in Winter 2027/2028 instead.');
    done.push('64-20023 exit exam rejected');

    // ===== One subject per role =====
    // Actions both the Advisor and the Coordinator can take (48, 60, 63, 74, 80, 81, 82), and refunds
    // and cancellations both the Coordinator and the Administrator can make (102), each get a second,
    // untouched student, so every role can be tested on its own.
    await fullSchedule('64-20025'); await ready('64-20025');
    await slotChange('64-20025', 0, 'My lab clashes with a family commitment.');
    done.push('64-20025 ready for review, slot change pending (Laila; 64-20001 is the other)');
    await fullSchedule('64-20026'); await ready('64-20026');
    await fullSchedule('64-20027'); await ready('64-20027');
    done.push('64-20026 and 64-20027 ready for review, nothing pending, so each can be processed');
    await fullSchedule('64-20028'); await fullSchedule('64-20029');
    done.push('64-20028 and 64-20029 complete valid drafts, ready to be marked Ready for Student Review');
    done.push('64-20032 not started, bachelor-project eligible (64-20014 is the other)');
    await openDraft('64-20030'); await fillDraft('64-20030', { spare: 6, maxCourses: 3, slots: false });
    request = await requestExtraHours('64-20030');
    await decideExtraHours(request, 'Approved', 'Eligibility confirmed.');
    await as('64-20030')('POST', `/extra-hours-requests/${reqId(request)}/settle/wallet`, { confirm: true });
    const [yehiaPaid] = await as('64-20030')('GET', '/financial-records/mine').then((r) => (r.records || r.items || []).filter((x) => x.status === 'Paid'));
    await as('64-20030')('POST', `/extra-hours-requests/records/${yehiaPaid.id || yehiaPaid._id}/reversal-request`, { reason: 'I dropped the extra course in the first week.' });
    done.push('64-20030 extra hours paid, refund requested (64-20020 is the other)');
    await openDraft('64-20031'); await fillDraft('64-20031', { spare: 6 }); await save('64-20031');
    request = await requestExtraHours('64-20031');
    await decideExtraHours(request, 'Approved', 'Eligibility confirmed.');
    await as('64-20031')('POST', `/extra-hours-requests/${reqId(request)}/settle/installment`, { confirm: true });
    const [nadineDeferred] = await as('64-20031')('GET', '/financial-records/mine').then((r) => (r.records || r.items || []).filter((x) => x.status === 'Outstanding'));
    await as('64-20031')('POST', `/extra-hours-requests/records/${nadineDeferred.id || nadineDeferred._id}/reversal-request`, { reason: 'The extra course was withdrawn from my plan.' });
    done.push('64-20031 extra hours deferred, cancellation requested (64-20015 is the other)');

    // ===== Normal-student swaps (reqs 35-39) =====
    const groupIds = async (sid, letters) => {
      const s = who(sid);
      const groups = await StandardScheduleGroup.find({ major: s.major, semester: s.currentSemester }).lean();
      return groups.filter((g) => letters.includes(g.name.slice(-1))).map((g) => String(g._id));
    };
    const swap = async (sid, letters) => (await as(sid)('POST', '/schedule-swaps', { desiredGroupIds: await groupIds(sid, letters) })).request;
    const swapId = (r) => r._id || r.id;
    await swap('64-30001', ['B']);
    const ziad = await swap('64-30002', ['B']);
    await as('64-30004')('PATCH', `/schedule-swaps/${swapId(ziad)}/complete`);
    await as('64-20004')('PATCH', `/schedule-swaps/${swapId(await swap('64-20004', ['B']))}/withdraw`);
    await swap('64-20004', ['C']);
    const amr = await swap('64-30009', ['B']);
    await ScheduleSwapRequest.updateOne({ _id: swapId(amr) }, { $set: { status: 'Expired' } });
    done.push('swaps: 64-30001 open, 64-30002/64-30004 completed, 64-20004 withdrawn then open, 64-30009 expired');

    // ===== Full slots =====
    // Group B of CS semester 5 and group C of DMET semester 7 are filled to capacity, so the slot
    // pickers and slot-change alternatives show full sessions. Slots a pending request asks for stay open.
    const CourseOffering = require('./models/CourseOffering');
    const Term = require('./models/Term');
    const admin = as('admin@guc.edu.eg');
    const current = await Term.findOne({ name: 'Winter', academicYear: '2026/2027' }).lean();
    const wanted = new Set((await require('./models/SlotChangeRequest').find({ status: 'Pending' }).lean()).map((r) => String(r.requestedSlot)));
    let full = 0;
    for (const [major, semester, groupNumber] of [['CS', 5, 2], ['DMET', 7, 3]]) {
      const offerings = await CourseOffering.find({ term: current._id, eligibleGroups: { $elemMatch: { major, semester } } }).lean();
      for (const offering of offerings) {
        for (const slot of offering.slots.filter((s) => s.groupNumber === groupNumber && s.assignedCount > 0 && !wanted.has(String(s._id)))) {
          try {
            await admin('PATCH', `/offerings/${offering._id}/slots/${slot._id}`, { maxCapacity: slot.assignedCount });
          } catch {
            // The admin form refuses a slot whose room already clashes in the generated timetable; set it directly.
            await CourseOffering.updateOne({ _id: offering._id, 'slots._id': slot._id }, { $set: { 'slots.$.maxCapacity': slot.assignedCount } });
          }
          full += 1;
        }
      }
    }
    done.push(`${full} full slots (CS semester 5 group B, DMET semester 7 group C)`);

    // ===== Dates =====
    // Everything above happened within a minute. Each student's records move back by their own
    // number of days (keeping their order), so history and financial records can be filtered by date.
    const db = mongoose.connection.db;
    const KEEP = new Set(['deadline', 'advisingDeadline', 'swapDeadline', 'termStart', 'termEnd', 'expiresAt']);
    const shift = (value, ms) => {
      if (value instanceof Date) return new Date(value.getTime() - ms);
      if (Array.isArray(value)) return value.map((item) => shift(item, ms));
      if (value && typeof value === 'object' && value.constructor === Object) {
        return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, KEEP.has(key) ? item : shift(item, ms)]));
      }
      return value;
    };
    const students = [...people.values()].filter((u) => u.studentId).sort((a, b) => a.studentId.localeCompare(b.studentId));
    for (const [index, student] of students.entries()) {
      const ms = (((index * 5) % 34) + 2) * 86400000 + (index % 8) * 3600000;
      for (const name of ['workflowactions', 'advisingscheduledrafts', 'slotchangerequests', 'extrahoursrequests', 'financialrecords',
        'financialreversalrequests', 'mandatorycourseremovalrequests', 'graduationplans', 'exitexamrequests', 'scheduleswaprequests', 'wallettransactions']) {
        for (const doc of await db.collection(name).find({ student: student._id }).toArray()) {
          await db.collection(name).replaceOne({ _id: doc._id }, shift(doc, ms));
        }
      }
      for (const doc of await db.collection('notifications').find({ $or: [{ user: student._id }, { 'meta.studentId': student.studentId }] }).toArray()) {
        await db.collection('notifications').replaceOne({ _id: doc._id }, shift(doc, ms));
      }
    }
    done.push('records spread over the last five weeks');

    return `Seeded sprint 2 scenarios:\n  ${done.join('\n  ')}`;
  } finally {
    console.warn = warn; console.log = log;
    await new Promise((resolve) => server.close(resolve));
    for (const [key, value] of Object.entries(saved)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
  }
}

module.exports = { buildScenarios, WALLET_TOP_UPS, clashFreeSlots };
