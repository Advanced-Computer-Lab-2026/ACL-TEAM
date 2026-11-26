// Shared by the extra-hours pages: the Advisor's form (req 83), the Coordinator's list and
// details (reqs 84-87) and the Advisor's and student's request and payment views (reqs 95, 97).

export const DECISION_TONE = { Pending: 'warning', Approved: 'success', Rejected: 'danger', Withdrawn: 'neutral' };
export const SETTLEMENT_TONE = {
  'Awaiting Payment Choice': 'warning',
  Paid: 'success',
  'Deferred to Next Installment': 'info',
  Failed: 'danger',
  Cancelled: 'neutral',
  Refunded: 'neutral',
};

export const egp = (n) => `${Number(n || 0).toLocaleString('en-US')} EGP`;
export { formatDate as day, formatDateTime as dateTime } from '../../ui';
export const hoursText = (n) => `${n} hour${n === 1 ? '' : 's'}`;
export const CATEGORY_LABEL = { core: 'Core', elective: 'Elective', huma: 'Humanities' };
export const pendingReversalOf = (request) => (request.history || []).find((entry) => ['Cancellation requested', 'Refund requested'].includes(entry.action));

// Financial record statuses, toned like the Financial records page (reqs 98-100)
export const RECORD_TONE = { Paid: 'success', Outstanding: 'warning', Pending: 'warning', Failed: 'danger', Refunded: 'neutral', Cancelled: 'neutral' };
// A history entry is a decision, a settlement status or the submission
export const historyTone = (action) => ['Cancellation requested', 'Refund requested'].includes(action) ? 'warning' : DECISION_TONE[action] || SETTLEMENT_TONE[action] || 'info';
// Settlement option as the student reads it (req 97)
export const settlementText = (record) => {
  if (record.option === 'Next installment') return 'Deferred to Next Installment';
  return `Pay Now${record.method ? ` - ${record.method}` : ''}`;
};
// Record status as the student reads it (req 97): an outstanding deferred charge is scheduled, not unpaid
export const recordStatusText = (record) => {
  if (record.status === 'Outstanding') return 'Deferred / Scheduled for Installment';
  if (record.status === 'Pending') return 'Checkout in progress';
  return record.status;
};
