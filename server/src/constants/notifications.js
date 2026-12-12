const ROLES = require('./roles');

const NOTIFICATION_CATEGORIES = Object.freeze({
  GENERAL: 'general',
  ADVISING_DEADLINE: 'advising_deadline',
  // Normal Student events
  SCHEDULE_SWAP: 'schedule_swap',
  // Advising Student & Normal Student schedule processing
  SCHEDULE_PROCESSING: 'schedule_processing',
  // Advising Student events
  ADVISING_SCHEDULE_REVIEW: 'advising_schedule_review',
  SLOT_CHANGE_DECISION: 'slot_change_decision',
  SCHEDULE_REOPENING: 'schedule_reopening',
  EXTRA_HOURS_DECISION: 'extra_hours_decision',
  PAYMENT: 'payment',
  DEFERRED_CHARGE: 'deferred_charge',
  REFUND: 'refund',
  GRADUATION_PLAN_DECISION: 'graduation_plan_decision',
  EXIT_EXAM_DECISION: 'exit_exam_decision',
  PROBATION_WARNING: 'probation_warning',
  // Advisor events
  STUDENT_ASSIGNED: 'student_assigned',
  SLOT_CHANGE_SUBMITTED: 'slot_change_submitted',
  SLOT_CHANGE_WITHDRAWN: 'slot_change_withdrawn',
  // Coordinator events: something needs the Coordinator's action
  COORDINATOR_GRADUATION_PLAN: 'coordinator_graduation_plan',
  COORDINATOR_EXIT_EXAM: 'coordinator_exit_exam',
  COORDINATOR_COURSE_REMOVAL: 'coordinator_course_removal',
  COORDINATOR_EXTRA_HOURS: 'coordinator_extra_hours',
  COORDINATOR_FINANCIAL_REVERSAL: 'coordinator_financial_reversal',
  // A pending request passed its turnaround target (request turnaround tracker)
  TURNAROUND_ESCALATION: 'turnaround_escalation',
});

const NOTIFICATION_CATEGORY_LABELS = Object.freeze({
  [NOTIFICATION_CATEGORIES.GENERAL]: 'General',
  [NOTIFICATION_CATEGORIES.ADVISING_DEADLINE]: 'Advising deadline',
  [NOTIFICATION_CATEGORIES.SCHEDULE_SWAP]: 'Schedule swap',
  [NOTIFICATION_CATEGORIES.SCHEDULE_PROCESSING]: 'Schedule processing',
  [NOTIFICATION_CATEGORIES.ADVISING_SCHEDULE_REVIEW]: 'Advising schedule review',
  [NOTIFICATION_CATEGORIES.SLOT_CHANGE_DECISION]: 'Slot-change decision',
  [NOTIFICATION_CATEGORIES.SCHEDULE_REOPENING]: 'Schedule reopened',
  [NOTIFICATION_CATEGORIES.EXTRA_HOURS_DECISION]: 'Extra-hours decision',
  [NOTIFICATION_CATEGORIES.PAYMENT]: 'Payment',
  [NOTIFICATION_CATEGORIES.DEFERRED_CHARGE]: 'Deferred charge',
  [NOTIFICATION_CATEGORIES.REFUND]: 'Refund',
  [NOTIFICATION_CATEGORIES.GRADUATION_PLAN_DECISION]: 'Graduation-plan decision',
  [NOTIFICATION_CATEGORIES.EXIT_EXAM_DECISION]: 'Exit-exam decision',
  [NOTIFICATION_CATEGORIES.PROBATION_WARNING]: 'Probation warning',
  [NOTIFICATION_CATEGORIES.STUDENT_ASSIGNED]: 'Student assigned',
  [NOTIFICATION_CATEGORIES.SLOT_CHANGE_SUBMITTED]: 'Slot-change request',
  [NOTIFICATION_CATEGORIES.SLOT_CHANGE_WITHDRAWN]: 'Slot-change withdrawn',
  [NOTIFICATION_CATEGORIES.COORDINATOR_GRADUATION_PLAN]: 'Graduation plan submitted',
  [NOTIFICATION_CATEGORIES.COORDINATOR_EXIT_EXAM]: 'Exit-exam request',
  [NOTIFICATION_CATEGORIES.COORDINATOR_COURSE_REMOVAL]: 'Mandatory-course removal',
  [NOTIFICATION_CATEGORIES.COORDINATOR_EXTRA_HOURS]: 'Extra-hours request',
  [NOTIFICATION_CATEGORIES.COORDINATOR_FINANCIAL_REVERSAL]: 'Financial reversal',
  [NOTIFICATION_CATEGORIES.TURNAROUND_ESCALATION]: 'Overdue request',
});

// Strict rule: each student type and advisor only receives notifications relevant to their role.
const ROLE_ALLOWED_CATEGORIES = Object.freeze({
  [ROLES.NORMAL_STUDENT]: Object.freeze([
    NOTIFICATION_CATEGORIES.GENERAL,
    NOTIFICATION_CATEGORIES.SCHEDULE_SWAP,
    NOTIFICATION_CATEGORIES.SCHEDULE_PROCESSING,
  ]),
  [ROLES.ADVISING_STUDENT]: Object.freeze([
    NOTIFICATION_CATEGORIES.GENERAL,
    NOTIFICATION_CATEGORIES.ADVISING_SCHEDULE_REVIEW,
    NOTIFICATION_CATEGORIES.SLOT_CHANGE_DECISION,
    NOTIFICATION_CATEGORIES.SCHEDULE_PROCESSING,
    NOTIFICATION_CATEGORIES.SCHEDULE_REOPENING,
    NOTIFICATION_CATEGORIES.EXTRA_HOURS_DECISION,
    NOTIFICATION_CATEGORIES.PAYMENT,
    NOTIFICATION_CATEGORIES.DEFERRED_CHARGE,
    NOTIFICATION_CATEGORIES.REFUND,
    NOTIFICATION_CATEGORIES.GRADUATION_PLAN_DECISION,
    NOTIFICATION_CATEGORIES.EXIT_EXAM_DECISION,
    NOTIFICATION_CATEGORIES.PROBATION_WARNING,
  ]),
  [ROLES.ADVISOR]: Object.freeze([
    NOTIFICATION_CATEGORIES.ADVISING_DEADLINE,
    NOTIFICATION_CATEGORIES.GENERAL,
    NOTIFICATION_CATEGORIES.STUDENT_ASSIGNED,
    NOTIFICATION_CATEGORIES.SLOT_CHANGE_SUBMITTED,
    NOTIFICATION_CATEGORIES.SLOT_CHANGE_WITHDRAWN,
  ]),
  [ROLES.COORDINATOR]: Object.freeze(Object.values(NOTIFICATION_CATEGORIES)),
  [ROLES.ADMINISTRATOR]: Object.freeze(Object.values(NOTIFICATION_CATEGORIES)),
});

function isCategoryAllowedForRole(category, role) {
  if (!category || category === NOTIFICATION_CATEGORIES.GENERAL) return true;
  if (!role) return true;
  const allowed = ROLE_ALLOWED_CATEGORIES[role];
  return Array.isArray(allowed) ? allowed.includes(category) : false;
}

module.exports = {
  NOTIFICATION_CATEGORIES,
  NOTIFICATION_CATEGORY_LABELS,
  ROLE_ALLOWED_CATEGORIES,
  isCategoryAllowedForRole,
};

