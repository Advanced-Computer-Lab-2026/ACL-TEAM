const User = require('../models/User');
const Draft = require('../models/AdvisingScheduleDraft');
const SlotChange = require('../models/SlotChangeRequest');
const Removal = require('../models/MandatoryCourseRemovalRequest');
const ExitExamRequest = require('../models/ExitExamRequest');
const GraduationPlan = require('../models/GraduationPlan');
const Action = require('../models/WorkflowAction');
const Registration = require('../models/CourseRegistration');
const ROLES = require('../constants/roles');

const REQUEST_TYPES = Object.freeze({ draft: 'Draft preparation', group_swap: 'Group swap',
  review: 'Student review', slot_change: 'Slot change', removal: 'Mandatory removal',
  approval: 'Extra-hours approval', settlement: 'Payment / settlement', processing: 'Schedule processing',
  exit_exam: 'Exit-exam request', graduation_plan: 'Graduation-plan review' });
const id = (value) => String(value?._id || value || '');
const when = (record) => new Date(record?.createdAt || record?.submittedAt || 0).getTime();

// Pure derivation: deliberately never reads User.workflowStatus, blockingStep or
// pendingRequestType, or a draft's free-text blockingStep.
function deriveStudentWork(student, {
  draft, actions = [], slots = [], removals = [], exitExamRequests = [], graduationPlans = [], registered = false,
} = {}) {
  const advising = student.role === ROLES.ADVISING_STUDENT;
  const ordered = [...actions].sort((a, b) => when(b) - when(a) || id(b._id).localeCompare(id(a._id)));
  const cycleIndex = ordered.findIndex((event) => event.kind === 'draft');
  const cycleActions = cycleIndex < 0 ? ordered : ordered.slice(0, cycleIndex + 1);
  const latest = (kind) => cycleActions.find((event) => event.kind === kind);
  const requests = [];
  const add = (type, status, pending, description, reference = null) => requests.push({
    type, label: REQUEST_TYPES[type], status, pending, description, reference,
  });
  let workflowStatus;
  let blockingStep = null;
  let complete = false;

  if (!advising) {
    const swap = ordered.find((event) => event.kind === 'group_swap');
    const processing = ordered.find((event) => event.kind === 'processing');
    if (swap && (!processing || when(swap) >= when(processing))) {
      workflowStatus = { open: 'Swap request open', completed: 'Swap completed', withdrawn: 'Swap withdrawn' }[swap.state];
      blockingStep = swap.state === 'open' ? 'Waiting for a matching swap partner' : null;
      complete = swap.state !== 'open';
    } else {
      complete = processing?.state === 'processed' || registered || Boolean(student.standardScheduleGroup);
      workflowStatus = complete ? 'Schedule assigned' : 'Awaiting schedule assignment';
      blockingStep = complete ? null : 'Coordinator must assign a standard schedule';
    }
    // Keep completed swap actions visible even after a subsequent swap was opened.
    for (const event of ordered.filter((event) => event.kind === 'group_swap')) {
      add('group_swap', event.state === 'open' && event !== swap ? 'Opened (history)'
        : { open: 'Open', completed: 'Completed', withdrawn: 'Withdrawn' }[event.state],
        event === swap && event.state === 'open' && (!processing || when(event) >= when(processing)),
        event.groupName || 'Group-based schedule swap', id(event._id));
    }
  } else {
    for (const request of slots) add('slot_change', request.status, request.status === 'Pending',
      `${request.courseCode} · ${request.slotType} · Group ${request.toGroupNumber}`, id(request._id));
    for (const request of removals) add('removal', request.status, request.status === 'Pending',
      `${request.courseCode} · ${request.reasonType}`, id(request._id));
    for (const request of exitExamRequests) add('exit_exam', request.status, request.status === 'Pending',
      `${request.courseCode} · ${request.reason}`, id(request._id));
    for (const plan of graduationPlans) add('graduation_plan', 'Submitted', true,
      'Graduation plan is awaiting Coordinator review', id(plan._id));
    const review = latest('review');
    const approval = latest('approval')?.state || draft?.bachelorProject?.approvalStatus;
    const settlement = cycleActions.find((event) => event.kind === 'settlement' && event.state !== 'Refunded')?.state
      || (draft?.settlementDecision === 'Approved' ? 'Paid' : draft?.settlementDecision === 'Deferred' ? 'Deferred' : null)
      || (draft?.bachelorProject?.paymentStatus === 'Paid' ? 'Paid' : null);
    const needsApproval = Boolean((draft?.bachelorProject && !['Approved', 'Not Required'].includes(approval))
      || (draft?.status === 'Pending Approval' && !['Approved', 'Rejected'].includes(approval)));
    const needsSettlement = draft?.bachelorProject && !['Paid', 'Deferred'].includes(settlement)
      && draft.bachelorProject.paymentStatus !== 'Not Required';
    const processed = draft?.status === 'Processed';
    const reviewPending = !processed && draft?.status === 'Ready for Student Review';
    const revised = !processed && (draft?.reviewRequiredAfterReopen || draft?.status === 'Reopened' || review?.state === 'Revision Requested');

    if (draft?.bachelorProject || latest('approval') || needsApproval) add('approval', approval || 'Pending', !processed && needsApproval,
      approval === 'Rejected' ? 'Revise the extra-hours request' : 'Extra-hours decision');
    if (reviewPending || review) add('review', review?.state || 'Ready for Student Review', reviewPending || (revised && review?.state === 'Revision Requested'),
      reviewPending ? 'Student must review the draft schedule' : 'Latest schedule review action');
    if (draft?.bachelorProject || settlement || draft?.settlementDecision === 'Rejected') add('settlement', settlement || (draft?.settlementDecision === 'Rejected' ? 'Rejected' : 'Pending'), !processed && (needsSettlement || draft?.settlementDecision === 'Rejected'),
      settlement === 'Deferred' ? 'Charges deferred to the next installment' : 'Resolve schedule charges');

    const pendingChanges = requests.filter((request) => ['slot_change', 'removal'].includes(request.type) && request.pending);
    if (pendingChanges.length) {
      workflowStatus = 'Change request pending';
      blockingStep = `${pendingChanges.length} change request${pendingChanges.length === 1 ? '' : 's'} awaiting a decision`;
    } else if (processed) {
      workflowStatus = 'Processed'; complete = true;
    } else if (!student.advisor) {
      workflowStatus = 'Awaiting Advisor assignment'; blockingStep = 'Coordinator must assign an Advisor';
    } else if (!draft) {
      workflowStatus = 'Not started'; blockingStep = 'Advisor must open the draft schedule';
    } else if (needsApproval) {
      workflowStatus = approval === 'Rejected' ? 'Approval rejected' : 'Pending approval';
      blockingStep = approval === 'Rejected' ? 'Advisor must revise the rejected extra-hours request' : 'Extra-hours approval is required';
    } else if (revised) {
      workflowStatus = 'Reopened for revision'; blockingStep = 'Advisor must revise the draft schedule';
    } else if (reviewPending) {
      workflowStatus = 'Awaiting student review'; blockingStep = 'Student must review the draft schedule';
    } else if (needsSettlement || draft?.settlementDecision === 'Rejected') {
      workflowStatus = 'Awaiting settlement'; blockingStep = 'Student must resolve schedule charges';
    } else if (settlement === 'Deferred') {
      workflowStatus = 'Settlement deferred'; blockingStep = 'Advisor must process the schedule after deferred settlement';
    } else if (review?.state === 'Approved' || settlement === 'Paid') {
      workflowStatus = 'Ready for processing'; blockingStep = 'Advisor must process the schedule';
    } else {
      workflowStatus = 'Draft in progress'; blockingStep = 'Advisor must prepare the draft for student review';
    }
    if (!pendingChanges.length && (!draft || (!processed && !reviewPending && !needsApproval && !needsSettlement && !review && !settlement))) {
      add('draft', draft ? 'In progress' : 'Not started', true, blockingStep);
    }
    if (processed || ['Ready for processing', 'Settlement deferred'].includes(workflowStatus)) {
      add('processing', processed ? 'Completed' : 'Pending', !processed,
        processed ? 'Schedule processing completed' : 'Process the schedule');
    }
  }
  return { _id: student._id, fullName: student.fullName, studentId: student.studentId, email: student.email,
    studentType: student.role, advisor: student.advisor || null, isActive: student.isActive,
    enrollmentStatus: student.enrollmentStatus, workflowStatus, blockingStep, complete,
    requests, pendingCount: requests.filter((request) => request.pending).length,
    needsAction: Boolean(blockingStep) || requests.some((request) => request.pending),
    lastActionAt: ordered[0]?.createdAt || draft?.updatedAt || null };
}

async function getPendingWork() {
  const students = await User.find({ role: { $in: [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT] } })
    .select('_id fullName studentId email role advisor isActive enrollmentStatus standardScheduleGroup')
    .populate('advisor', 'fullName email').sort({ fullName: 1, _id: 1 }).lean();
  const studentIds = students.map((student) => student._id);
  const filter = { student: { $in: studentIds } };
  const [drafts, actions, slots, removals, exitExamRequests, graduationPlanRequests, registrations] = await Promise.all([
    Draft.find(filter).select('student status reviewRequiredAfterReopen bachelorProject settlementDecision updatedAt').lean(),
    Action.find(filter).select('student kind state groupName createdAt').sort({ createdAt: -1, _id: -1 }).lean(),
    SlotChange.find(filter).select('student status courseCode slotType toGroupNumber submittedAt').sort({ submittedAt: -1 }).lean(),
    Removal.find(filter).select('student status courseCode reasonType submittedAt').sort({ submittedAt: -1 }).lean(),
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
  const rows = students.map((student) => deriveStudentWork(student, { draft: byDraft.get(id(student)),
    actions: byAction.get(id(student)), slots: bySlot.get(id(student)), removals: byRemoval.get(id(student)),
    exitExamRequests: byExitExamRequest.get(id(student)), graduationPlans: byGraduationPlan.get(id(student)),
    registered: registered.has(id(student)) }));
  return { generatedAt: new Date(), students: rows, exitExamRequests, graduationPlanRequests, requestTypes: REQUEST_TYPES,
    summary: { students: rows.length, needsAction: rows.filter((row) => row.needsAction).length,
      pendingRequests: rows.reduce((sum, row) => sum + row.pendingCount, 0), completed: rows.filter((row) => row.complete && !row.needsAction).length } };
}
module.exports = { getPendingWork, deriveStudentWork, REQUEST_TYPES };
