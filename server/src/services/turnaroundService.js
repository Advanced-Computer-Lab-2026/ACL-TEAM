const User = require('../models/User');
const Notification = require('../models/Notification');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const MandatoryCourseRemovalRequest = require('../models/MandatoryCourseRemovalRequest');
const SlotChangeRequest = require('../models/SlotChangeRequest');
const ExitExamRequest = require('../models/ExitExamRequest');
const GraduationPlan = require('../models/GraduationPlan');
const FinancialReversalRequest = require('../models/FinancialReversalRequest');
const WorkflowAction = require('../models/WorkflowAction');
const AdvisingScheduleDraft = require('../models/AdvisingScheduleDraft');
const ROLES = require('../constants/roles');
const { NOTIFICATION_CATEGORIES } = require('../constants/notifications');
const { collectSteps, summarizeTurnaround, durationText } = require('../utils/turnaround');
const formatDatabaseError = require('../utils/formatDatabaseError');

// Request turnaround tracker with auto-escalation.
// Reads the timestamps every request and workflow action already records; it stores nothing of
// its own except the escalation notifications, whose reminderKey makes each escalation happen once.

const STUDENT = 'fullName studentId';
const KEY_PREFIX = 'turnaround:';

async function loadSteps() {
  const [extraHours, removals, slotChanges, exitExams, graduationPlans, reversals, actions, drafts] = await Promise.all([
    ExtraHoursRequest.find().select('student code requestedHours decision.status decision.at settlement.status createdAt updatedAt').populate('student', STUDENT).lean(),
    MandatoryCourseRemovalRequest.find().select('student courseCode reasonType status submittedAt reviewedAt updatedAt').populate('student', STUDENT).lean(),
    SlotChangeRequest.find().select('student courseCode slotType status submittedAt reviewedAt withdrawnAt updatedAt').populate('student', STUDENT).lean(),
    ExitExamRequest.find().select('student courseCode status createdAt reviewedAt updatedAt').populate('student', STUDENT).lean(),
    GraduationPlan.find({ submittedAt: { $ne: null } }).select('student status submittedAt coordinatorDecision.reviewedAt').populate('student', STUDENT).lean(),
    FinancialReversalRequest.find().select('student requestCode kind status createdAt updatedAt').populate('student', STUDENT).lean(),
    WorkflowAction.find({ kind: { $in: ['draft', 'review', 'processing'] } }).select('student kind state createdAt').populate('student', STUDENT).lean(),
    AdvisingScheduleDraft.find().select('student status').lean(),
  ]);
  return collectSteps({ extraHours, removals, slotChanges, exitExams, graduationPlans, reversals, actions, drafts });
}

// "<step key>:<reference>" -> when it was first escalated.
async function loadEscalations() {
  const notifications = await Notification.find({ reminderKey: { $regex: `^${KEY_PREFIX}` } }).select('reminderKey createdAt').lean();
  const escalated = new Map();
  for (const notification of notifications) {
    const key = String(notification.reminderKey).slice(KEY_PREFIX.length).split(':').slice(0, 2).join(':');
    const at = notification.createdAt || null;
    if (!escalated.has(key) || (at && escalated.get(key) && at < escalated.get(key))) escalated.set(key, at);
  }
  return escalated;
}

async function getTurnaroundReport(now = new Date()) {
  const [steps, escalated] = await Promise.all([loadSteps(), loadEscalations()]);
  return { generatedAt: now, ...summarizeTurnaround(steps, { now, escalated }) };
}

// Sends one notification per overdue request to every active Coordinator. The unique reminderKey
// means a request is escalated once, however often this runs or however many servers run it.
async function escalateOverdue(now = new Date()) {
  const [steps, coordinators] = await Promise.all([
    loadSteps(),
    User.find({ role: ROLES.COORDINATOR, isActive: { $ne: false } }).select('_id').lean(),
  ]);
  const { overdue } = summarizeTurnaround(steps, { now });
  if (!overdue.length || !coordinators.length) return { overdue: overdue.length, escalated: 0, notifications: 0 };
  await Notification.init(); // the unique sparse reminderKey index must exist before upserting
  const newlyEscalated = new Set();
  let notifications = 0;
  for (const item of overdue) {
    const student = item.student.studentId ? `${item.student.fullName} (${item.student.studentId})` : item.student.fullName;
    const message = `Overdue ${item.type.toLowerCase()}: ${item.description} for ${student} has waited ${durationText(item.waitingHours)} at "${item.step}" (target ${durationText(item.targetHours)}). Escalated for your follow-up.`;
    for (const coordinator of coordinators) {
      const reminderKey = `${KEY_PREFIX}${item.escalationKey}:${coordinator._id}`;
      try {
        const result = await Notification.updateOne({ reminderKey }, { $setOnInsert: {
          user: coordinator._id, reminderKey, category: NOTIFICATION_CATEGORIES.TURNAROUND_ESCALATION,
          type: 'warning', read: false, createdAt: now, updatedAt: now, message,
          meta: { entityType: 'turnaround_escalation', entityId: item.reference, studentName: item.student.fullName, studentId: item.student.studentId },
        } }, { upsert: true, runValidators: true, timestamps: false });
        if (result.upsertedCount) { notifications += 1; newlyEscalated.add(item.escalationKey); }
      } catch (error) {
        if (error.code !== 11000) throw error; // another worker escalated it at the same moment
      }
    }
  }
  return { overdue: overdue.length, escalated: newlyEscalated.size, notifications };
}

// Runs without anyone opening the page: once at start-up, then every hour.
function startTurnaroundEscalationScheduler({ intervalMs = 3600000 } = {}) {
  let inFlight = null;
  const tick = () => {
    if (inFlight) return inFlight;
    inFlight = escalateOverdue()
      .catch((error) => console.error('Turnaround escalation failed:', formatDatabaseError(error)))
      .finally(() => { inFlight = null; });
    return inFlight;
  };
  void tick();
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return async () => { clearInterval(timer); await inFlight; };
}

module.exports = { getTurnaroundReport, escalateOverdue, startTurnaroundEscalationScheduler, loadSteps };
