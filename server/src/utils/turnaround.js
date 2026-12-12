const { STEPS, HOUR_MS } = require('../constants/turnaround');

// Request turnaround tracker. Pure functions over records the app already stores: each request's
// submitted and decided timestamps, and the recorded workflow actions of an advising schedule.

const id = (value) => String(value?._id || value || '');
const time = (value) => { const t = value ? new Date(value).getTime() : NaN; return Number.isFinite(t) ? t : null; };
const round1 = (value) => Math.round(value * 10) / 10;
const who = (student) => ({ id: id(student), fullName: student?.fullName || 'Student', studentId: student?.studentId || '' });

// One waiting step: started when the request reached the step, ended when it left (null: still waiting).
const entry = (key, reference, student, description, startedAt, endedAt) => ({
  key, reference: id(reference), student: who(student), description, startedAt: time(startedAt), endedAt: time(endedAt),
});

// Turns the stored records into waiting steps. Records without a usable start time are skipped.
function collectSteps({ extraHours = [], removals = [], slotChanges = [], exitExams = [], graduationPlans = [],
  reversals = [], actions = [], drafts = [] } = {}) {
  const steps = [];
  for (const request of extraHours) {
    const status = request.decision?.status || 'Pending';
    const submitted = request.createdAt;
    const decided = status === 'Pending' ? null : request.decision?.at || request.updatedAt;
    steps.push(entry('extra_hours_decision', request, request.student, `${request.code || 'Extra hours'} · ${request.requestedHours ?? '?'} extra hours`, submitted, decided));
    if (status === 'Approved' && request.settlement?.status) {
      const waiting = ['Awaiting Payment Choice', 'Failed', 'Cancelled'].includes(request.settlement.status);
      steps.push(entry('extra_hours_settlement', request, request.student, `${request.code || 'Extra hours'} · payment`, decided, waiting ? null : request.updatedAt));
    }
  }
  for (const request of removals) {
    steps.push(entry('removal_decision', request, request.student, `${request.courseCode} · ${request.reasonType || 'removal'}`,
      request.submittedAt, request.status === 'Pending' ? null : request.reviewedAt || request.updatedAt));
  }
  for (const request of slotChanges) {
    steps.push(entry('slot_change_decision', request, request.student, `${request.courseCode} · ${request.slotType || 'slot'} change`,
      request.submittedAt, request.status === 'Pending' ? null : request.reviewedAt || request.withdrawnAt || request.updatedAt));
  }
  for (const request of exitExams) {
    steps.push(entry('exit_exam_decision', request, request.student, `${request.courseCode} · exit exam`,
      request.createdAt, request.status === 'Pending' ? null : request.reviewedAt || request.updatedAt));
  }
  for (const plan of graduationPlans) {
    if (!plan.submittedAt) continue;
    const reviewed = time(plan.coordinatorDecision?.reviewedAt);
    const pending = plan.status === 'Submitted';
    // A decision recorded before this submission belongs to an earlier round.
    if (!pending && (reviewed == null || reviewed < time(plan.submittedAt))) continue;
    steps.push(entry('graduation_plan_review', plan, plan.student, 'Graduation plan review', plan.submittedAt, pending ? null : reviewed));
  }
  for (const request of reversals) {
    steps.push(entry('financial_reversal_decision', request, request.student, `${request.requestCode || ''} ${request.kind || 'Reversal'}`.trim(),
      request.createdAt, request.status === 'Pending' ? null : request.updatedAt));
  }

  // Advising schedule: sent for review -> student answers -> advisor processes.
  const draftByStudent = new Map(drafts.map((draft) => [id(draft.student), draft]));
  const byStudent = new Map();
  for (const action of actions) {
    const key = id(action.student);
    if (!byStudent.has(key)) byStudent.set(key, []);
    byStudent.get(key).push(action);
  }
  for (const [studentKey, list] of byStudent) {
    const ordered = list.filter((action) => time(action.createdAt) != null).sort((a, b) => time(a.createdAt) - time(b.createdAt));
    const draft = draftByStudent.get(studentKey);
    ordered.forEach((action, index) => {
      const later = ordered.slice(index + 1);
      if (action.kind === 'review' && action.state === 'Ready for Student Review') {
        const answer = later.find((next) => (next.kind === 'review' && next.state !== 'Ready for Student Review') || next.kind === 'processing' || next.kind === 'draft');
        const waiting = !answer && draft?.status === 'Ready for Student Review';
        if (answer || waiting) steps.push(entry('schedule_review', action, action.student, 'Draft schedule sent for review', action.createdAt, answer?.createdAt || null));
      }
      if (action.kind === 'review' && action.state === 'Approved') {
        const done = later.find((next) => next.kind === 'processing' || next.kind === 'draft' || next.kind === 'review');
        const waiting = !done && draft && draft.status !== 'Processed';
        if (done?.kind === 'processing' || waiting) steps.push(entry('schedule_processing', action, action.student, 'Reviewed schedule waiting to be processed', action.createdAt, done?.createdAt || null));
      }
    });
  }
  return steps.filter((step) => step.startedAt != null && (step.endedAt == null || step.endedAt >= step.startedAt));
}

// Statistics per request type and step, plus the pending requests that are past their target.
// escalatedKeys: "<step key>:<reference>" of requests already escalated to the Coordinator.
function summarizeTurnaround(steps, { now = new Date(), escalated = new Map() } = {}) {
  const nowMs = new Date(now).getTime();
  const rows = [];
  const overdue = [];
  for (const [key, config] of Object.entries(STEPS)) {
    const own = steps.filter((step) => step.key === key);
    const done = own.filter((step) => step.endedAt != null).map((step) => (step.endedAt - step.startedAt) / HOUR_MS);
    const pending = own.filter((step) => step.endedAt == null).map((step) => ({ step, hours: Math.max(0, (nowMs - step.startedAt) / HOUR_MS) }));
    const late = pending.filter((item) => item.hours > config.targetHours);
    for (const { step, hours } of late) {
      const escalationKey = `${key}:${step.reference}`;
      overdue.push({
        key, escalationKey, reference: step.reference, type: config.type, step: config.step, owner: config.owner,
        student: step.student, description: step.description, waitingSince: new Date(step.startedAt),
        waitingHours: round1(hours), targetHours: config.targetHours, overdueHours: round1(hours - config.targetHours),
        escalated: escalated.has(escalationKey), escalatedAt: escalated.get(escalationKey) || null,
      });
    }
    const sorted = [...done].sort((a, b) => a - b);
    rows.push({
      key, type: config.type, step: config.step, owner: config.owner, targetHours: config.targetHours,
      completed: done.length,
      averageHours: done.length ? round1(done.reduce((sum, hours) => sum + hours, 0) / done.length) : null,
      medianHours: done.length ? round1(sorted.length % 2 ? sorted[(sorted.length - 1) / 2] : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2) : null,
      longestHours: done.length ? round1(sorted[sorted.length - 1]) : null,
      withinTarget: done.length ? Math.round((done.filter((hours) => hours <= config.targetHours).length / done.length) * 100) : null,
      pending: pending.length,
      oldestPendingHours: pending.length ? round1(Math.max(...pending.map((item) => item.hours))) : null,
      overdue: late.length,
    });
  }
  overdue.sort((a, b) => b.overdueHours - a.overdueHours || a.escalationKey.localeCompare(b.escalationKey));
  const completed = rows.reduce((sum, row) => sum + row.completed, 0);
  const metTarget = rows.reduce((sum, row) => sum + (row.withinTarget == null ? 0 : Math.round((row.withinTarget / 100) * row.completed)), 0);
  return {
    rows,
    overdue,
    summary: {
      completed,
      pending: rows.reduce((sum, row) => sum + row.pending, 0),
      overdue: overdue.length,
      escalated: overdue.filter((item) => item.escalated).length,
      withinTarget: completed ? Math.round((metTarget / completed) * 100) : null,
    },
  };
}

// "2 days 3 hours" style text for notifications.
function durationText(hours) {
  const whole = Math.max(0, Math.round(hours));
  const days = Math.floor(whole / 24);
  const rest = whole % 24;
  const parts = [];
  if (days) parts.push(`${days} day${days === 1 ? '' : 's'}`);
  if (rest || !days) parts.push(`${rest} hour${rest === 1 ? '' : 's'}`);
  return parts.join(' ');
}

module.exports = { collectSteps, summarizeTurnaround, durationText };
