export const NOTIFICATION_CATEGORY_LABELS = {
  general: 'General',
  advising_deadline: 'Advising deadline',
  schedule_swap: 'Schedule swap',
  schedule_processing: 'Schedule processing',
  advising_schedule_review: 'Advising schedule review',
  slot_change_decision: 'Slot-change decision',
  schedule_reopening: 'Schedule reopened',
  extra_hours_decision: 'Extra-hours decision',
  payment: 'Payment',
  deferred_charge: 'Deferred charge',
  refund: 'Refund',
  graduation_plan_decision: 'Graduation-plan decision',
  exit_exam_decision: 'Exit-exam decision',
  probation_warning: 'Probation warning',
  student_assigned: 'Student assigned',
  slot_change_submitted: 'Slot-change request',
  slot_change_withdrawn: 'Slot-change withdrawn',
  coordinator_graduation_plan: 'Graduation plan submitted',
  coordinator_exit_exam: 'Exit-exam request',
  coordinator_course_removal: 'Mandatory-course removal',
  coordinator_extra_hours: 'Extra-hours request',
  coordinator_financial_reversal: 'Financial reversal',
  turnaround_escalation: 'Overdue request',
};

// Where a Coordinator opens the item a notification is about. Only pages that already exist.
// A path is returned only when the notification names the item that page needs.
export const COORDINATOR_ENTITY_PATHS = {
  extra_hours_request: (id) => (id ? `/coordinator/extra-hours-requests/${id}` : null),
  mandatory_course_removal_request: (id) => (id ? `/coordinator/mandatory-course-removal-requests/${id}` : null),
  graduation_plan: () => '/coordinator/pending-work',
  exit_exam_request: () => '/coordinator/pending-work',
  financial_reversal_request: () => '/coordinator/financial-records',
  turnaround_escalation: () => '/coordinator/turnaround',
};

export const ROLE_NOTIFICATION_CATEGORIES = {
  'Normal Student': [
    'schedule_swap',
    'schedule_processing',
    'general',
  ],
  'Advising Student': [
    'advising_schedule_review',
    'slot_change_decision',
    'schedule_processing',
    'schedule_reopening',
    'extra_hours_decision',
    'payment',
    'deferred_charge',
    'refund',
    'graduation_plan_decision',
    'exit_exam_decision',
    'probation_warning',
    'general',
  ],
  Advisor: [
    'advising_deadline',
    'student_assigned',
    'slot_change_submitted',
    'slot_change_withdrawn',
    'general',
  ],
};

export function categoryLabel(category) {
  if (!category || category === 'general') return null;
  return NOTIFICATION_CATEGORY_LABELS[category] || category;
}

export function categoriesForRole(role) {
  return ROLE_NOTIFICATION_CATEGORIES[role] || Object.keys(NOTIFICATION_CATEGORY_LABELS);
}

