const User = require('../models/User');
const Draft = require('../models/AdvisingScheduleDraft');
const SlotChange = require('../models/SlotChangeRequest');
const Removal = require('../models/MandatoryCourseRemovalRequest');
const ExitExamRequest = require('../models/ExitExamRequest');
const GraduationPlan = require('../models/GraduationPlan');
const Action = require('../models/WorkflowAction');
const Registration = require('../models/CourseRegistration');
const Swap = require('../models/ScheduleSwapRequest');
const ExtraHours = require('../models/ExtraHoursRequest');
const Term = require('../models/Term');
const ROLES = require('../constants/roles');

const REQUEST_TYPES = Object.freeze({ draft: 'Draft preparation', group_swap: 'Group swap',
  review: 'Student review', slot_change: 'Slot change', removal: 'Mandatory removal',
  approval: 'Extra-hours approval', settlement: 'Payment / settlement', processing: 'Schedule processing',
  exit_exam: 'Exit-exam request', graduation_plan: 'Graduation-plan review' });
const id = (value) => String(value?._id || value || '');
const when = (record) => new Date(record?.createdAt || record?.submittedAt || 0).getTime();

// Pure derivation: deliberately never reads User.workflowStatus, blockingStep or
// pendingRequestType, or a draft's free-text blockingStep. Every page that shows a student's
// workflow status uses this (through workflowFor), with the status names of requirement 6.
function deriveStudentWork(student, {
  draft, actions = [], slots = [], removals = [], exitExamRequests = [], graduationPlans = [], registered = false,
  swaps = [], extraHours = [],
} = {}) {
  const advising = student.role === ROLES.ADVISING_STUDENT;
  const ordered = [...actions].sort((a, b) => when(b) - when(a) || id(b._id).localeCompare(id(a._id)));
  const cycleIndex = ordered.findIndex((event) => event.kind === 'draft');
  const cycleActions = cycleIndex < 0 ? ordered : ordered.slice(0, cycleIndex + 1);
  const latest = (kind) => cycleActions.find((event) => event.kind === kind);
  const requests = [];
  // extra (optional): when the request was submitted, the reason given, and for a slot change
  // the session the student picked. The Coordinator's expanded row shows them.
  const add = (type, status, pending, description, reference = null, extra = {}) => requests.push({
    type, label: REQUEST_TYPES[type], status, pending, description, reference,
    submittedAt: extra.submittedAt || null, reason: extra.reason || '', requestedSlot: extra.requestedSlot ? id(extra.requestedSlot) : null,
  });
  let workflowStatus;
  let blockingStep = null;
  let complete = false;

  if (!advising) {
    const swap = ordered.find((event) => event.kind === 'group_swap');
    const processing = ordered.find((event) => event.kind === 'processing');
    // The newest swap request record is the source of truth (it also knows Expired);
    // recorded swap actions are the fallback for students without one.
    const record = swaps[0];
    const swapState = record ? record.status.toLowerCase() : swap?.state;
    const swapAt = record ? new Date(record.updatedAt || record.createdAt || 0).getTime() : when(swap);
    if (swapState && (!processing || swapAt >= when(processing))) {
      workflowStatus = { open: 'Swap Request Open', completed: 'Swap Completed', withdrawn: 'Swap Withdrawn', expired: 'Swap Expired' }[swapState];
      blockingStep = swapState === 'open' ? 'Waiting for a matching swap partner' : null;
      complete = swapState !== 'open';
    } else {
      complete = processing?.state === 'processed' || registered || Boolean(student.standardScheduleGroup);
      workflowStatus = complete ? 'Schedule Assigned' : 'Awaiting Schedule Assignment';
      blockingStep = complete ? null : 'Coordinator must assign a standard schedule';
    }
    // Keep completed swap actions visible even after a subsequent swap was opened.
    for (const event of ordered.filter((event) => event.kind === 'group_swap')) {
      add('group_swap', event.state === 'open' && event !== swap ? 'Opened (history)'
        : { open: 'Open', completed: 'Completed', withdrawn: 'Withdrawn' }[event.state],
        event === swap && event.state === 'open' && swapState === 'open' && (!processing || when(event) >= when(processing)),
        event.groupName || 'Group-based schedule swap', id(event._id), { submittedAt: event.createdAt });
    }
  } else {
    for (const request of slots) add('slot_change', request.status, request.status === 'Pending',
      `${request.courseCode} · ${request.slotType} · Group ${request.toGroupNumber}`, id(request._id),
      { submittedAt: request.submittedAt, reason: request.reason, requestedSlot: request.requestedSlot });
    for (const request of removals) add('removal', request.status, request.status === 'Pending',
      `${request.courseCode} · ${request.reasonType}`, id(request._id), { submittedAt: request.submittedAt, reason: request.reason });
    for (const request of exitExamRequests) add('exit_exam', request.status, request.status === 'Pending',
      `${request.courseCode} · ${request.reason}`, id(request._id), { submittedAt: request.submittedAt, reason: request.reason });
    for (const plan of graduationPlans) add('graduation_plan', 'Submitted', true,
      'Graduation plan is awaiting Coordinator review', id(plan._id), { submittedAt: plan.submittedAt });
    const review = latest('review');
    // The newest live extra-hours request (reqs 83-97) outranks older draft-level settlement fields.
    const ehr = extraHours.find((request) => request.decision?.status !== 'Withdrawn'
      && !['Cancelled', 'Refunded'].includes(request.settlement?.status));
    const ehrDecision = ehr?.decision?.status;
    const ehrApproved = ehrDecision === 'Approved';
    const ehrAwaiting = ehrApproved && ['Awaiting Payment Choice', 'Failed'].includes(ehr.settlement?.status);
    const ehrSettled = ehrApproved ? { Paid: 'Paid', 'Deferred to Next Installment': 'Deferred' }[ehr.settlement?.status] || null : null;
    const approval = latest('approval')?.state || draft?.bachelorProject?.approvalStatus;
    const settlement = ehrAwaiting ? null : ehrSettled
      || cycleActions.find((event) => event.kind === 'settlement' && event.state !== 'Refunded')?.state
      || (draft?.settlementDecision === 'Approved' ? 'Paid' : draft?.settlementDecision === 'Deferred' ? 'Deferred' : null)
      || (draft?.bachelorProject?.paymentStatus === 'Paid' ? 'Paid' : null);
    const rejected = !ehr && approval === 'Rejected' && Boolean(draft?.bachelorProject || draft?.status === 'Pending Approval');
    const needsApproval = ehrDecision === 'Pending' || (!ehr && Boolean((draft?.bachelorProject && !['Approved', 'Not Required', 'Rejected'].includes(approval))
      || (draft?.status === 'Pending Approval' && !['Approved', 'Rejected'].includes(approval))));
    const needsSettlement = ehrAwaiting || (!ehr && draft?.bachelorProject && !['Paid', 'Deferred'].includes(settlement)
      && draft.bachelorProject.paymentStatus !== 'Not Required');
    const processed = draft?.status === 'Processed';
    const reviewPending = !processed && draft?.status === 'Ready for Student Review';
    const revised = !processed && (draft?.reviewRequiredAfterReopen || draft?.status === 'Reopened' || review?.state === 'Revision Requested');

    if (ehr) {
      add('approval', ehrDecision, !processed && ehrDecision === 'Pending', `${ehr.code} · ${ehr.requestedHours} extra hours`, id(ehr._id),
        { submittedAt: ehr.submittedAt || ehr.createdAt });
    } else if (draft?.bachelorProject || latest('approval') || needsApproval) {
      add('approval', approval || 'Pending', !processed && (needsApproval || rejected),
        approval === 'Rejected' ? 'Revise the extra-hours request' : 'Extra-hours decision');
    }
    if (reviewPending || review) add('review', review?.state || 'Ready for Student Review', reviewPending || (revised && review?.state === 'Revision Requested'),
      reviewPending ? 'Student must review the draft schedule' : 'Latest schedule review action', null, { submittedAt: review?.createdAt });
    if (ehrApproved) {
      add('settlement', ehr.settlement?.status || 'Awaiting Payment Choice', !processed && ehrAwaiting,
        ehrSettled === 'Deferred' ? 'Charges deferred to the next installment' : `${ehr.code} · payment`, id(ehr._id),
        { submittedAt: ehr.submittedAt || ehr.createdAt });
    } else if (!ehr && (draft?.bachelorProject || settlement || draft?.settlementDecision === 'Rejected')) {
      add('settlement', settlement || (draft?.settlementDecision === 'Rejected' ? 'Rejected' : 'Pending'), !processed && (needsSettlement || draft?.settlementDecision === 'Rejected'),
        settlement === 'Deferred' ? 'Charges deferred to the next installment' : 'Resolve schedule charges');
    }

    const pendingChanges = requests.filter((request) => ['slot_change', 'removal'].includes(request.type) && request.pending);
    if (pendingChanges.length) {
      workflowStatus = 'Change Request Pending';
      blockingStep = `${pendingChanges.length} change request${pendingChanges.length === 1 ? '' : 's'} awaiting a decision`;
    } else if (processed) {
      workflowStatus = 'Processed'; complete = true;
    } else if (!student.advisor) {
      workflowStatus = 'Awaiting Advisor Assignment'; blockingStep = 'Coordinator must assign an Advisor';
    } else if (!draft) {
      workflowStatus = 'Not Started'; blockingStep = 'Advisor must open the draft schedule';
    } else if (needsApproval) {
      workflowStatus = 'Pending Approval'; blockingStep = 'Coordinator must decide the extra-hours request';
    } else if (rejected) {
      workflowStatus = 'Draft'; blockingStep = 'Advisor must revise the rejected extra-hours request';
    } else if (revised) {
      workflowStatus = 'Reopened'; blockingStep = 'Advisor must revise the draft schedule';
    } else if (reviewPending) {
      workflowStatus = 'Ready for Student Review'; blockingStep = 'Student must review the draft schedule';
    } else if (needsSettlement || draft?.settlementDecision === 'Rejected') {
      workflowStatus = 'Awaiting Payment Choice'; blockingStep = 'Student must choose a payment option';
    } else if (settlement === 'Deferred') {
      workflowStatus = 'Deferred to Next Installment'; blockingStep = 'Advisor must process the schedule';
    } else if (review?.state === 'Approved' || settlement === 'Paid') {
      workflowStatus = 'Ready to Process'; blockingStep = 'Advisor must process the schedule';
    } else {
      workflowStatus = 'Draft'; blockingStep = 'Advisor must prepare the draft for student review';
    }
    if (!pendingChanges.length && (!draft || (!processed && !reviewPending && !needsApproval && !needsSettlement && !review && !settlement))) {
      add('draft', draft ? 'In Progress' : 'Not Started', true, blockingStep);
    }
    if (processed || ['Ready to Process', 'Deferred to Next Installment'].includes(workflowStatus)) {
      add('processing', processed ? 'Completed' : 'Pending', !processed,
        processed ? 'Schedule processing completed' : 'Process the schedule');
    }
  }
  return { _id: student._id, fullName: student.fullName, studentId: student.studentId, email: student.email,
    studentType: student.role, currentSemester: student.currentSemester ?? null, advisor: student.advisor || null, isActive: student.isActive,
    enrollmentStatus: student.enrollmentStatus, workflowStatus, blockingStep, complete,
    requests, pendingCount: requests.filter((request) => request.pending).length,
    needsAction: Boolean(blockingStep) || requests.some((request) => request.pending),
    lastActionAt: ordered[0]?.createdAt || draft?.updatedAt || null,
    // The newest recorded workflow actions, for the Coordinator's expanded row.
    activity: ordered.slice(0, 5).map((event) => ({ kind: event.kind, state: event.state, at: event.createdAt || null })) };
}

// Loads every record the derivation reads for the matching students and derives each one.
async function loadWork(match = {}) {
  const students = await User.find({ ...match, role: { $in: [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT] } })
    .select('_id fullName studentId email role currentSemester advisor isActive enrollmentStatus standardScheduleGroup')
    .populate('advisor', 'fullName email').sort({ fullName: 1, _id: 1 }).lean();
  const studentIds = students.map((student) => student._id);
  const filter = { student: { $in: studentIds } };
  const [drafts, actions, slots, removals, exitExamRequests, graduationPlanRequests, registrations, swaps, extraHours] = await Promise.all([
    Draft.find(filter).select('student status reviewRequiredAfterReopen bachelorProject settlementDecision updatedAt').lean(),
    Action.find(filter).select('student kind state groupName createdAt').sort({ createdAt: -1, _id: -1 }).lean(),
    SlotChange.find(filter).select('student status courseCode slotType toGroupNumber reason requestedSlot submittedAt').sort({ submittedAt: -1 }).lean(),
    Removal.find(filter).select('student status courseCode reasonType reason submittedAt').sort({ submittedAt: -1 }).lean(),
    ExitExamRequest.find(filter)
      .select('student advisor courseCode reason status responseNote submittedAt reviewedAt')
      .populate('student', 'fullName studentId email')
      .populate('advisor', 'fullName email')
      .sort({ submittedAt: -1 })
      .lean(),
    GraduationPlan.find({ student: { $in: studentIds }, status: 'Submitted' })
      .select('student advisor status terms totalCreditHours remainingCourseCount submittedAt')
      .populate('student', 'fullName studentId email')
      .populate('advisor', 'fullName email')
      .sort({ submittedAt: -1 })
      .lean(),
    Registration.find({ ...filter, status: 'registered', academicResult: { $exists: false } }).select('student').lean(),
    Swap.find({ $or: [filter, { completedBy: { $in: studentIds } }] }).select('student completedBy status createdAt updatedAt')
      .sort({ updatedAt: -1, _id: -1 }).lean(),
    ExtraHours.find(filter).select('student code requestedHours decision.status settlement.status submittedAt createdAt')
      .sort({ submittedAt: -1, createdAt: -1 }).lean(),
  ]);
  const group = (records) => {
    const map = new Map();
    for (const record of records) { const key = id(record.student); if (!map.has(key)) map.set(key, []); map.get(key).push(record); }
    return map;
  };
  const byDraft = new Map(drafts.map((draft) => [id(draft.student), draft]));
  const byAction = group(actions); const bySlot = group(slots); const byRemoval = group(removals);
  const byExitExamRequest = group(exitExamRequests);
  const byGraduationPlan = group(graduationPlanRequests);
  const registered = new Set(registrations.map((record) => id(record.student)));
  // A swap belongs to the requester and, once completed, to the student who completed it.
  const bySwap = new Map();
  for (const swap of swaps) {
    for (const key of new Set([id(swap.student), id(swap.completedBy)].filter(Boolean))) {
      if (!bySwap.has(key)) bySwap.set(key, []);
      bySwap.get(key).push(swap);
    }
  }
  const byExtraHours = group(extraHours);
  const rows = students.map((student) => deriveStudentWork(student, { draft: byDraft.get(id(student)),
    actions: byAction.get(id(student)), slots: bySlot.get(id(student)), removals: byRemoval.get(id(student)),
    exitExamRequests: byExitExamRequest.get(id(student)), graduationPlans: byGraduationPlan.get(id(student)),
    registered: registered.has(id(student)), swaps: bySwap.get(id(student)), extraHours: byExtraHours.get(id(student)) }));
  return { rows, exitExamRequests, graduationPlanRequests };
}

// The workflow status and blocking step of the given students, keyed by student id.
async function workflowFor(studentIds) {
  if (!studentIds.length) return new Map();
  const { rows } = await loadWork({ _id: { $in: studentIds } });
  return new Map(rows.map((row) => [id(row._id), { workflowStatus: row.workflowStatus, blockingStep: row.blockingStep }]));
}

// The term whose deadlines apply now: the one running today, else the next to start, else the latest.
async function currentTerm(now = new Date()) {
  const terms = await Term.find().select('name academicYear termStart termEnd advisingDeadline swapDeadline').sort({ termStart: 1 }).lean();
  const term = terms.find((t) => t.termStart <= now && now <= t.termEnd) || terms.find((t) => t.termStart > now) || terms[terms.length - 1];
  return term ? { _id: term._id, name: term.name, academicYear: term.academicYear,
    advisingDeadline: term.advisingDeadline, swapDeadline: term.swapDeadline } : null;
}

async function getPendingWork() {
  const [{ rows, exitExamRequests, graduationPlanRequests }, term] = await Promise.all([loadWork(), currentTerm()]);
  return { generatedAt: new Date(), term, students: rows, exitExamRequests, graduationPlanRequests, requestTypes: REQUEST_TYPES,
    summary: { students: rows.length, needsAction: rows.filter((row) => row.needsAction).length,
      pendingRequests: rows.reduce((sum, row) => sum + row.pendingCount, 0), completed: rows.filter((row) => row.complete && !row.needsAction).length } };
}
// System-wide workflow status counts, filterable by semester and student type (Coordinator / Administrator).
async function getWorkflowStatusReport({ semester = null, studentType = '' } = {}) {
  const [{ rows }, term] = await Promise.all([loadWork(), currentTerm()]);
  const availableSemesters = [...new Set(rows.map((r) => r.currentSemester).filter((s) => Number.isInteger(s)))]
    .sort((a, b) => a - b);

  const filtered = rows.filter((row) => {
    if (semester != null && row.currentSemester !== semester) return false;
    if (studentType && row.studentType !== studentType) return false;
    return true;
  });

  const grouped = new Map();
  for (const row of filtered) {
    const key = row.workflowStatus || 'Unknown';
    if (!grouped.has(key)) {
      grouped.set(key, { status: key, count: 0, advisingCount: 0, normalCount: 0 });
    }
    const bucket = grouped.get(key);
    bucket.count += 1;
    if (row.studentType === ROLES.ADVISING_STUDENT) bucket.advisingCount += 1;
    else if (row.studentType === ROLES.NORMAL_STUDENT) bucket.normalCount += 1;
  }

  const totalStudents = filtered.length;
  const statusRows = [...grouped.values()]
    .sort((a, b) => b.count - a.count || a.status.localeCompare(b.status))
    .map((bucket) => ({
      ...bucket,
      percentage: totalStudents ? Math.round((bucket.count / totalStudents) * 1000) / 10 : 0,
    }));

  return {
    generatedAt: new Date(),
    term,
    filters: { semester, studentType: studentType || '' },
    summary: {
      totalStudents,
      distinctStatuses: statusRows.length,
      advisingStudents: filtered.filter((r) => r.studentType === ROLES.ADVISING_STUDENT).length,
      normalStudents: filtered.filter((r) => r.studentType === ROLES.NORMAL_STUDENT).length,
    },
    rows: statusRows,
    filterOptions: {
      semesters: availableSemesters,
      studentTypes: [ROLES.ADVISING_STUDENT, ROLES.NORMAL_STUDENT],
    },
  };
}

module.exports = { getPendingWork, getWorkflowStatusReport, deriveStudentWork, loadWork, workflowFor, REQUEST_TYPES };
