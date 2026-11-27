const User = require('../models/User');
const Course = require('../models/Course');
const Term = require('../models/Term');
const AdvisingScheduleDraft = require('../models/AdvisingScheduleDraft');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const FinancialRecord = require('../models/FinancialRecord');
const FinancialReversalRequest = require('../models/FinancialReversalRequest');
const ROLES = require('../constants/roles');
const {
  PRICE_PER_HOUR, MAX_TOTAL_HOURS, MAX_EXTRA_NOT_GRADUATING, DECISIONS, SETTLEMENT_OPTIONS, SETTLEMENT_STATUSES,
} = require('../constants/extraHours');
const { buildContext } = require('./draftScheduleController');
const { loadHistory } = require('./historyController');
const { buildGraduationPlan, futureTerms, GraduationPlanError } = require('../services/graduationPlanService');
const { calculateCreditHourAllowances } = require('../utils/advisingStudentSummary');
const recordWorkflowAction = require('../utils/recordWorkflowAction');
const approveBachelorProject = require('../utils/approveBachelorProject');
const { bachelorSelectionError } = require('../utils/bachelorProjectRules');
const { notifyExtraHoursDecision, notifyExtraHoursWithdrawn, notifyCoordinators } = require('../services/notificationService');
const { isSettleable, nextInstallmentLabel } = require('./extraHoursSettlementController');
const { isConfigured: gatewayConfigured } = require('../services/stripeCheckout');
const {
  checkEligibility, storedEligibility, committedExtraHours, requestableCourses, validateItems,
} = require('../utils/extraHoursRules');

// Req 83 - Member 4 (Advisor): request extra credit hours for an advising student and
// choose the courses and the hours for each. The rules are in utils/extraHoursRules.js.
// The request is made for the term of the student's draft schedule.
// Req 84 - Coordinator: view all extra-hours requests and their details.
// Req 85 - Coordinator: search extra-hours requests by student ID.
// Req 86 - Coordinator: filter them by requesting Advisor, decision, settlement option and status.
// Req 87 - Coordinator: approve or reject a request with a response note.
// Req 95 - Advising Student, Advisor and Coordinator: view a request's status and decision history.

const OPEN_DRAFT = ['Draft', 'Reopened', 'Pending Approval'];
const STUDENT_FIELDS = 'studentId fullName email role advisor faculty major currentSemester gpa academicStanding';
const MAX_NOTE = 1000;

class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const fail = (res, err, fallback) => {
  if (err instanceof HttpError) return res.status(err.status).json({ message: err.message, ...err.extra });
  if (err?.name === 'ValidationError') {
    return res.status(400).json({ message: Object.values(err.errors || {})[0]?.message || fallback });
  }
  console.error(`${fallback}:`, err.message);
  return res.status(500).json({ message: fallback });
};

const person = (user) => (user && typeof user === 'object' && user._id
  ? { _id: user._id, fullName: user.fullName, email: user.email }
  : null);

// One request as the Advisor, the Coordinator (req 84) and the student (req 95) see it.
// The Advisor's note on submission is written for the Coordinator, so students do not get it.
async function pendingReversalsFor(requestIds) {
  const byRequest = new Map();
  if (!requestIds.length) return byRequest;
  const pending = await FinancialReversalRequest.find({ request: { $in: requestIds }, status: 'Pending' })
    .select('request kind reason student createdAt').populate('student', 'fullName email').sort({ createdAt: 1 }).lean();
  for (const reversal of pending) {
    const key = String(reversal.request);
    if (!byRequest.has(key)) byRequest.set(key, []);
    byRequest.get(key).push({ action: `${reversal.kind} requested`, by: reversal.student, note: reversal.reason, at: reversal.createdAt });
  }
  return byRequest;
}

function toRow(request, { forStudent = false, pendingReversals = [] } = {}) {
  const student = request.student && typeof request.student === 'object' && request.student._id ? request.student : null;
  const term = request.term && typeof request.term === 'object' && request.term._id ? request.term : null;
  return {
    _id: request._id,
    code: request.code,
    student: student
      ? { _id: student._id, fullName: student.fullName, studentId: student.studentId, email: student.email, major: student.major, currentSemester: student.currentSemester }
      : null,
    advisor: person(request.advisor),
    term: term ? { _id: term._id, name: term.name, academicYear: term.academicYear } : null,
    items: (request.items || []).map(({ code, name, creditHours, repeated, pricePerHour, subtotal }) => ({
      code, name, creditHours, repeated: Boolean(repeated), pricePerHour, subtotal,
    })),
    requestedHours: request.requestedHours,
    totalCost: request.totalCost,
    eligibility: request.eligibility || null,
    decision: {
      status: request.decision?.status || 'Pending',
      note: request.decision?.note || '',
      by: person(request.decision?.by),
      at: request.decision?.at || null,
    },
    settlement: { option: request.settlement?.option || null, status: request.settlement?.status || null },
    hoursActive: Boolean(request.hoursActive),
    submittedAt: request.createdAt,
    history: [...(request.history || []), ...pendingReversals].sort((a, b) => new Date(a.at) - new Date(b.at)).map(({ action, by, note, at }) => ({
      action, by: person(by), note: forStudent && action === 'Submitted' ? '' : note || '', at,
    })),
  };
}

// A payment attempt or deferred charge for a request (reqs 91-94), shown with its status (req 95)
const recordRow = (record) => ({
  _id: record._id,
  reference: record.reference,
  option: record.option,
  method: record.method || null,
  amount: record.amount,
  installment: record.installment || null,
  status: record.status,
  // Same order as FinancialRecord's relevantDate virtual: the date of the latest status change
  relevantDate: record.refundedAt || record.cancelledAt || record.paidAt || record.failedAt || record.deferredAt || record.createdAt,
  reversal: record.reversal ? { kind: record.reversal.kind, reason: record.reversal.reason || '', at: record.reversal.at } : null,
});

const withPeople = (query) => query
  .populate('student', 'fullName studentId email major currentSemester')
  .populate('advisor', 'fullName email')
  .populate('term', 'name academicYear')
  .populate('decision.by', 'fullName email')
  .populate('history.by', 'fullName email');

// An Advisor works only on their own advising students (same rule as the draft schedule).
async function loadAdvisingStudent(rawId, user) {
  const id = String(rawId || '').trim();
  if (!id) throw new HttpError(400, 'Choose the advising student');
  const query = /^[a-f\d]{24}$/i.test(id) ? User.findById(id) : User.findOne({ studentId: id });
  const student = await query.select(STUDENT_FIELDS).lean();
  if (!student || student.role !== ROLES.ADVISING_STUDENT || String(student.advisor) !== String(user._id)) {
    throw new HttpError(404, 'Advising student not found');
  }
  return student;
}

// A student graduates within one year when every remaining required course fits into the
// next Winter, Spring and Summer terms. This uses the graduation-plan planner (req 103) with
// the 34-hour maximum as the term limit, since that is the most such a student may take.
async function graduatesWithinOneYear(student, now = new Date()) {
  if (!student.faculty || !student.major) return false;
  const [history, courses, calendarTerms] = await Promise.all([
    loadHistory(student),
    Course.find({ faculty: student.faculty, majors: student.major })
      .select('code name type creditHours prerequisites offeringSeason')
      .lean(),
    Term.find().select('name academicYear termStart termEnd').lean(),
  ]);
  if (!courses.length) return false;
  try {
    buildGraduationPlan({
      remainingCourses: history.remainingCourses,
      catalogCourses: courses,
      completedCodes: history.completedCourses.map((course) => course.code),
      currentCodes: history.currentCourses.map((course) => course.code),
      exitExamSubstitution: history.exitExamSubstitution,
      terms: futureTerms(calendarTerms, now, 3),
      baseCreditHourLimit: MAX_TOTAL_HOURS,
    });
    return true;
  } catch (err) {
    if (err instanceof GraduationPlanError) return false;
    throw err;
  }
}

// Everything the form and the checks need, for the term of the student's draft schedule.
async function loadRequestState(student) {
  const draft = await AdvisingScheduleDraft.findOne({ student: student._id }).lean();
  const context = await buildContext(student, draft);
  const { standardAllowance } = calculateCreditHourAllowances(student);
  const graduatingWithinYear = !context.onProbation && standardAllowance != null
    ? await graduatesWithinOneYear(student)
    : false;
  const requests = context.extraRequests || [];
  return {
    draft,
    context,
    courses: requestableCourses(context, draft, requests),
    base: {
      standardAllowance,
      allowance: draft?.bachelorProject ? 0 : context.allowance,
      onProbation: context.onProbation,
      graduatingWithinYear,
      currentHours: (draft?.courses || []).reduce((sum, course) => sum + (course.creditHours || 0), 0),
      committedHours: context.onProbation ? 0 : committedExtraHours(requests, draft?.approvedExtraHours),
    },
  };
}

const draftIsOpen = (draft) => Boolean(draft) && OPEN_DRAFT.includes(draft.status) && !draft.processedAt;

// Why the Advisor cannot submit a request right now; empty when they can.
function blockersFor({ draft, context, courses }, check) {
  const blockers = [];
  if (!draft) blockers.push('Open a draft schedule for this student first.');
  else if (!draftIsOpen(draft)) blockers.push(`The schedule is "${draft.status}", so courses cannot be added to it now.`);
  if (!context.term) blockers.push('No academic term is set up for advising yet.');
  blockers.push(...check.problems);
  if (!check.problems.length && check.availableHours === 0) {
    blockers.push(`No extra hours are left: the student's limit is already at the ${check.maxAllowedHours}-hour maximum for this term.`);
  }
  if (draftIsOpen(draft) && !courses.some((course) => !course.requestedIn)) {
    blockers.push('Every course the student can still take this term is already in the draft or in a request.');
  }
  return blockers;
}

// GET /api/extra-hours-requests/options/:studentId
// The request form: the student's term and hours, the eligibility checks, the courses that
// can be requested with their price per hour, and the requests already made for the student.
exports.options = async (req, res) => {
  try {
    const student = await loadAdvisingStudent(req.params.studentId, req.user);
    const state = await loadRequestState(student);
    const check = checkEligibility(state.base);
    const previous = await withPeople(ExtraHoursRequest.find({ student: student._id }))
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();
    const { term } = state.context;
    return res.json({
      student: {
        _id: student._id, studentId: student.studentId, fullName: student.fullName,
        major: student.major, currentSemester: student.currentSemester,
      },
      term: term ? { _id: term._id, name: term.name, academicYear: term.academicYear } : null,
      draft: state.draft ? { status: state.draft.status, open: draftIsOpen(state.draft) } : null,
      prices: PRICE_PER_HOUR,
      rules: { maxTotalHours: MAX_TOTAL_HOURS, maxExtraNotGraduating: MAX_EXTRA_NOT_GRADUATING },
      eligibility: check,
      blockers: blockersFor(state, check),
      courses: state.courses,
      requests: previous.map(toRow),
    });
  } catch (err) {
    return fail(res, err, 'Could not load the extra-hours request form');
  }
};

// POST /api/extra-hours-requests  body: { studentId, items: [{ courseCode, hours }], note? }
// Prices, totals and eligibility are worked out here; anything else in the body is ignored.
exports.create = async (req, res) => {
  try {
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
    if (note.length > MAX_NOTE) {
      throw new HttpError(400, 'Please fix the highlighted fields', { errors: { note: `Keep the note under ${MAX_NOTE} characters` } });
    }
    const student = await loadAdvisingStudent(req.body?.studentId, req.user);
    const state = await loadRequestState(student);
    const { draft, context, base, courses } = state;
    if (!draft) throw new HttpError(409, 'Open a draft schedule for this student first');
    if (!draftIsOpen(draft)) throw new HttpError(409, `The schedule is "${draft.status}", so courses cannot be added to it now`);
    if (!context.term) throw new HttpError(409, 'No academic term is set up for advising yet');
    if (base.onProbation) throw new HttpError(403, 'Probation students cannot receive extra hours');

    const { items, errors } = validateItems(req.body?.items, courses, Boolean(draft.bachelorProject));
    if (Object.keys(errors).length) {
      throw new HttpError(400, errors.items || 'Please fix the highlighted courses', { errors });
    }
    const selectionError = bachelorSelectionError(draft, context.extraRequests || [], items, context.courseByCode);
    if (selectionError) throw new HttpError(400, selectionError);
    const requestedHours = items.reduce((sum, item) => sum + item.creditHours, 0);
    const check = checkEligibility({ ...base, requestedHours });
    if (!check.passed) throw new HttpError(400, check.problems[0], { eligibility: check });

    const created = await ExtraHoursRequest.create({
      student: student._id,
      advisor: req.user._id,
      term: context.term._id,
      items,
      eligibility: storedEligibility(check),
      history: [{ action: 'Submitted', by: req.user._id, note }],
    });
    const request = toRow({
      ...(typeof created.toObject === 'function' ? created.toObject() : created),
      student,
      advisor: req.user,
      term: context.term,
      history: [{ action: 'Submitted', by: req.user, note, at: created.history?.[0]?.at || created.createdAt }],
    });
    await notifyCoordinators('extra_hours', student, {
      entityId: created._id,
      detail: `${request.code} for ${request.requestedHours} hour${request.requestedHours === 1 ? '' : 's'} (${request.totalCost} EGP)`,
    });
    return res.status(201).json({
      message: `Extra-hours request ${request.code} for ${request.requestedHours} hour${request.requestedHours === 1 ? '' : 's'} sent to the Coordinator`,
      request,
    });
  } catch (err) {
    return fail(res, err, 'Could not submit the extra-hours request');
  }
};

const OBJECT_ID = /^[a-f\d]{24}$/i;
const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// GET /api/extra-hours-requests?search=&student=&advisor=&decision=&settlementOption=&settlementStatus=
// Req 84 - every request with its details, newest first. Advisors see only their own requests
// and students only the requests made for them (req 95).
// Req 85 - search by student ID: part of an ID also matches ("12345" finds 61-12345), and
// several IDs can be separated by commas. `student` (database id) narrows to one student.
// Req 86 - filters by requesting Advisor, Coordinator decision, settlement option and settlement
// status; they combine with each other and with the search.
exports.list = async (req, res) => {
  try {
    const text = (name) => String(req.query[name] || '').trim();
    const search = text('search');
    const studentId = text('student');
    const advisor = text('advisor');
    const decision = text('decision');
    const settlementOption = text('settlementOption');
    const settlementStatus = text('settlementStatus');

    const errors = {};
    if (search && !/^[\d\s,-]+$/.test(search)) errors.search = 'Use the digits and hyphen of a student ID, for example 61-12345';
    if (advisor && !OBJECT_ID.test(advisor)) errors.advisor = 'Unknown Advisor';
    if (decision && !DECISIONS.includes(decision)) errors.decision = 'Unknown decision';
    if (settlementOption && !SETTLEMENT_OPTIONS.includes(settlementOption)) errors.settlementOption = 'Unknown settlement option';
    if (settlementStatus && !SETTLEMENT_STATUSES.includes(settlementStatus)) errors.settlementStatus = 'Unknown settlement status';
    if (Object.keys(errors).length) {
      const onlySearch = Object.keys(errors).length === 1 && errors.search;
      return res.status(400).json({
        message: onlySearch ? 'Search by student ID, for example 61-12345' : 'Please fix the highlighted filters',
        errors,
      });
    }
    if (studentId && !OBJECT_ID.test(studentId)) return res.status(400).json({ message: 'Unknown student' });

    const { role } = req.user;
    const filter = {};
    if (role === ROLES.ADVISOR) filter.advisor = req.user._id;
    else if (role === ROLES.ADVISING_STUDENT) filter.student = req.user._id;
    if (advisor && role === ROLES.COORDINATOR) filter.advisor = advisor;
    if (decision) filter['decision.status'] = decision;
    if (settlementOption) filter['settlement.option'] = settlementOption;
    if (settlementStatus) filter['settlement.status'] = settlementStatus;
    const conditions = [];
    if (studentId) conditions.push({ student: studentId });
    const terms = search.split(',').map((term) => term.trim()).filter(Boolean).slice(0, 10);
    if (terms.length) {
      const students = await User.find({
        role: ROLES.ADVISING_STUDENT,
        studentId: { $in: terms.map((term) => new RegExp(escapeRegExp(term))) },
      }).select('_id').lean();
      conditions.push({ student: { $in: students.map((s) => s._id) } });
    }
    if (conditions.length) filter.$and = conditions;

    const requests = await withPeople(ExtraHoursRequest.find(filter))
      .sort({ createdAt: -1 })
      .limit(500)
      .lean();
    const pendingByRequest = await pendingReversalsFor(requests.map((r) => r._id));

    // Filter choices (req 86). The Advisor list holds only Advisors who have made a request.
    const filterOptions = { decisions: DECISIONS, settlementOptions: SETTLEMENT_OPTIONS, settlementStatuses: SETTLEMENT_STATUSES };
    if (role === ROLES.COORDINATOR) {
      const advisorIds = await ExtraHoursRequest.distinct('advisor');
      const advisors = await User.find({ _id: { $in: advisorIds } }).select('fullName').sort({ fullName: 1 }).lean();
      filterOptions.advisors = advisors.map((a) => ({ _id: a._id, fullName: a.fullName }));
    }
    const view = { forStudent: role === ROLES.ADVISING_STUDENT };
    return res.json({ requests: requests.map((r) => toRow(r, { ...view, pendingReversals: pendingByRequest.get(String(r._id)) })), total: requests.length, filterOptions });
  } catch (err) {
    return fail(res, err, 'Could not load extra-hours requests');
  }
};

// GET /api/extra-hours-requests/:id - one request with all its details (req 84), its status and
// decision history and the payments or deferred charges made for it (req 95). Advisors open only
// their own requests and students only theirs.
exports.get = async (req, res) => {
  try {
    const id = String(req.params.id || '');
    const found = OBJECT_ID.test(id) ? await withPeople(ExtraHoursRequest.findById(id)).lean() : null;
    const idOf = (value) => String(value?._id || value);
    const { role } = req.user;
    const hidden = !found
      || (role === ROLES.ADVISOR && idOf(found.advisor) !== String(req.user._id))
      || (role === ROLES.ADVISING_STUDENT && idOf(found.student) !== String(req.user._id));
    if (hidden) return res.status(404).json({ message: 'Extra-hours request not found' });

    const records = await FinancialRecord.find({ request: found._id }).sort({ createdAt: 1 }).lean();
    const pendingByRequest = await pendingReversalsFor([found._id]);
    const response = {
      request: toRow(found, { forStudent: role === ROLES.ADVISING_STUDENT, pendingReversals: pendingByRequest.get(String(found._id)) }),
      records: records.map(recordRow),
    };
    // Reqs 90-94: what the student can do now. Paying needs an explicit confirmation of one option.
    if (role === ROLES.ADVISING_STUDENT) {
      const wallet = await User.findById(req.user._id).select('walletBalance').lean();
      const balance = wallet?.walletBalance || 0;
      const canSettle = isSettleable(found, records);
      response.settlement = {
        canSettle,
        walletBalance: balance,
        walletSufficient: balance >= found.totalCost,
        nextInstallment: nextInstallmentLabel(found.term),
        openCheckout: records.find((r) => r.method === 'Gateway' && r.status === 'Pending')?._id || null,
        gatewayAvailable: gatewayConfigured(), // card payments through Stripe (test mode) are set up
        retryAvailable: canSettle && ['Failed', 'Cancelled'].includes(found.settlement?.status),
      };
    }
    return res.json(response);
  } catch (err) {
    return fail(res, err, 'Could not load the extra-hours request');
  }
};

// Approval confirms the eligibility rules again (req 87), because the student's draft, standing
// or other requests may have changed since the Advisor sent this one. Returns the check and
// the reasons approval is not possible now.
async function approvalCheck(request, student) {
  const { draft, context, base } = await loadRequestState(student);
  const others = (context.extraRequests || []).filter((other) => String(other._id) !== String(request._id));
  const check = checkEligibility({
    ...base,
    committedHours: base.onProbation ? 0 : committedExtraHours(others, draft?.approvedExtraHours),
    requestedHours: request.requestedHours,
  });
  const problems = [...check.problems];
  const selectionError = bachelorSelectionError(draft, others, request.items || [], context.courseByCode);
  if (selectionError) problems.push(selectionError);
  if (!draftIsOpen(draft)) {
    problems.push(draft
      ? `The student's schedule is "${draft.status}", so courses cannot be added to it now.`
      : 'The student no longer has a draft schedule.');
  } else if (request.term && context.term && String(request.term) !== String(context.term._id)) {
    problems.push(`The student's draft schedule is now for ${context.term.name} ${context.term.academicYear}, not the term of this request.`);
  }
  const stillRequestable = new Set(requestableCourses(context, draft, others).map((course) => course.code));
  for (const item of request.items || []) {
    const course = context.courseByCode.get(item.code);
    if (draft?.bachelorProject && item.creditHours !== course?.creditHours) {
      problems.push(`Request all credit hours of ${item.code} taken with the bachelor project.`);
    }
    if (!stillRequestable.has(item.code)) {
      problems.push(`${item.code} is now in the draft schedule or can no longer be taken this term.`);
    }
  }
  return { check, problems };
}

// POST /api/extra-hours-requests/:id/decision  body: { decision: 'Approved' | 'Rejected', note }
// Req 87 - only a Pending request can be decided, and the response note is required. Approval
// confirms the eligibility rules and the itemized cost and moves the request to "Awaiting
// Payment Choice" so the student can settle it (req 90). It does not activate the extra hours
// or add the courses to the schedule; that happens after payment or deferral (reqs 91, 92).
exports.decide = async (req, res) => {
  try {
    const decision = String(req.body?.decision || '').trim();
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
    const errors = {};
    if (!['Approved', 'Rejected'].includes(decision)) errors.decision = 'Choose Approve or Reject';
    if (!note) errors.note = 'Write a response note for the Advisor and the student';
    else if (note.length > MAX_NOTE) errors.note = `Keep the note under ${MAX_NOTE} characters`;
    if (Object.keys(errors).length) throw new HttpError(400, 'Please fix the highlighted fields', { errors });

    const id = String(req.params.id || '');
    const request = OBJECT_ID.test(id) ? await ExtraHoursRequest.findById(id).lean() : null;
    if (!request) throw new HttpError(404, 'Extra-hours request not found');
    const current = request.decision?.status || 'Pending';
    if (current !== 'Pending') {
      throw new HttpError(409, current === 'Withdrawn'
        ? 'This request was withdrawn by the Advisor and can no longer be decided'
        : `This request was already ${current.toLowerCase()}`);
    }
    const student = await User.findById(request.student).select(STUDENT_FIELDS).lean();
    if (!student) throw new HttpError(404, 'The student of this request no longer exists');

    const at = new Date();
    const by = req.user._id;
    let update;
    if (decision === 'Approved') {
      const { check, problems } = await approvalCheck(request, student);
      if (problems.length) {
        throw new HttpError(409, `This request cannot be approved: ${problems[0]}`, { problems, eligibility: check });
      }
      update = {
        $set: {
          decision: { status: 'Approved', note, by, at },
          settlement: { option: null, status: 'Awaiting Payment Choice' },
          eligibility: storedEligibility(check),
        },
        $push: {
          history: {
            $each: [
              { action: 'Approved', by, note, at },
              { action: 'Awaiting Payment Choice', at, note: 'The student can now pay now or add the amount to the next installment.' },
            ],
          },
        },
      };
    } else {
      update = {
        $set: { decision: { status: 'Rejected', note, by, at } },
        $push: { history: { action: 'Rejected', by, note, at } },
      };
    }

    // Only a request that is still Pending is changed, so two Coordinators cannot both decide it
    const saved = await withPeople(ExtraHoursRequest.findOneAndUpdate(
      { _id: request._id, 'decision.status': 'Pending' },
      update,
      { new: true, runValidators: true }
    )).lean();
    if (!saved) throw new HttpError(409, 'This request was decided by someone else just now. Refresh the page to see the decision.');

    // The decision is saved; a failed log entry or notification must not undo it
    let projectApproved = false;
    if (decision === 'Approved') {
      try {
        projectApproved = await approveBachelorProject(student._id);
      } catch (err) {
        console.error('Could not approve the bachelor project:', err.message);
      }
    }
    try {
      await recordWorkflowAction(req, student, 'approval', decision);
    } catch (err) {
      console.error('Could not record the extra-hours decision:', err.message);
    }
    try {
      await notifyExtraHoursDecision(student, { requestedHours: saved.requestedHours, decision, note });
    } catch (err) {
      console.error('Could not notify the student of the extra-hours decision:', err.message);
    }

    return res.json({
      message: decision === 'Approved'
        ? `${saved.code} approved. ${student.fullName} can now choose how to pay; the extra hours are added after payment or deferral.${projectApproved ? ' The bachelor project on the draft is approved too.' : ''}`
        : `${saved.code} rejected.`,
      request: toRow(saved),
    });
  } catch (err) {
    return fail(res, err, 'Could not save the decision');
  }
};

// POST /api/extra-hours-requests/:id/withdraw  body: { note? }
// Req 96 - the Advisor who made a request withdraws it while it is still Pending. Approved,
// rejected, paid or deferred requests cannot be withdrawn; approved ones use the cancellation
// or refund flow. Settlement only starts after approval, so a Pending request has none.
exports.withdraw = async (req, res) => {
  try {
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : '';
    if (note.length > MAX_NOTE) {
      throw new HttpError(400, 'Please fix the highlighted fields', { errors: { note: `Keep the note under ${MAX_NOTE} characters` } });
    }
    const id = String(req.params.id || '');
    const request = OBJECT_ID.test(id) ? await ExtraHoursRequest.findById(id).lean() : null;
    // Another Advisor's request is reported as missing, as when opening it
    if (!request || String(request.advisor) !== String(req.user._id)) throw new HttpError(404, 'Extra-hours request not found');
    const current = request.decision?.status || 'Pending';
    if (current !== 'Pending') {
      throw new HttpError(409, current === 'Approved'
        ? 'This request was already approved, so it cannot be withdrawn. Use the cancellation or refund flow instead.'
        : `This request was already ${current.toLowerCase()} and cannot be withdrawn`);
    }

    const at = new Date();
    const by = req.user._id;
    // Only a request that is still Pending changes, so a Coordinator decision made at the same moment wins
    const saved = await withPeople(ExtraHoursRequest.findOneAndUpdate(
      { _id: request._id, advisor: req.user._id, 'decision.status': 'Pending' },
      {
        $set: { decision: { status: 'Withdrawn', note, by, at } },
        $push: { history: { action: 'Withdrawn', by, note, at } },
      },
      { new: true, runValidators: true }
    )).lean();
    if (!saved) throw new HttpError(409, 'The Coordinator decided this request just now. Refresh the page to see the decision.');

    // The withdrawal is saved; a failed notification must not undo it
    try {
      const student = await User.findById(request.student).select(STUDENT_FIELDS).lean();
      await notifyExtraHoursWithdrawn(student, { requestedHours: saved.requestedHours, note });
    } catch (err) {
      console.error('Could not notify the student of the withdrawal:', err.message);
    }

    return res.json({ message: `${saved.code} withdrawn. The Coordinator can no longer decide it.`, request: toRow(saved) });
  } catch (err) {
    return fail(res, err, 'Could not withdraw the extra-hours request');
  }
};

exports.ping = (req, res) => res.json({ module: 'extra-hours-requests' });
