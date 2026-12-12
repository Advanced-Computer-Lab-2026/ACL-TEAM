// Request turnaround tracker: the service target (in hours) for each waiting step.
// A pending request that has waited longer than its target is escalated to the Coordinator.
const HOUR_MS = 60 * 60 * 1000;

const STEPS = Object.freeze({
  extra_hours_decision: { type: 'Extra-hours request', step: 'Coordinator decision', owner: 'Coordinator', targetHours: 48 },
  extra_hours_settlement: { type: 'Extra-hours request', step: 'Student payment choice', owner: 'Student', targetHours: 72 },
  removal_decision: { type: 'Mandatory-course removal', step: 'Coordinator decision', owner: 'Coordinator', targetHours: 48 },
  slot_change_decision: { type: 'Slot-change request', step: 'Advisor decision', owner: 'Advisor', targetHours: 48 },
  exit_exam_decision: { type: 'Exit-exam request', step: 'Coordinator decision', owner: 'Coordinator', targetHours: 48 },
  graduation_plan_review: { type: 'Graduation plan', step: 'Coordinator review', owner: 'Coordinator', targetHours: 72 },
  financial_reversal_decision: { type: 'Financial reversal', step: 'Coordinator decision', owner: 'Coordinator', targetHours: 48 },
  schedule_review: { type: 'Advising schedule', step: 'Student review', owner: 'Student', targetHours: 72 },
  schedule_processing: { type: 'Advising schedule', step: 'Advisor processing', owner: 'Advisor', targetHours: 48 },
});

module.exports = { STEPS, HOUR_MS };
