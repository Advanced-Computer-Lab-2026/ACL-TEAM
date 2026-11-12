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

