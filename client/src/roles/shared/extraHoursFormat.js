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
export const day = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
export const dateTime = (d) => (d
  ? new Date(d).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })
  : '—');
export const hoursText = (n) => `${n} hour${n === 1 ? '' : 's'}`;
export const CATEGORY_LABEL = { core: 'Core', elective: 'Elective', huma: 'Humanities' };

// Financial record statuses, toned like the Financial records page (reqs 98-100)
export const RECORD_TONE = { Paid: 'success', Outstanding: 'warning', Pending: 'warning', Failed: 'danger', Refunded: 'neutral', Cancelled: 'neutral' };
// A history entry is a decision, a settlement status or the submission
export const historyTone = (action) => DECISION_TONE[action] || SETTLEMENT_TONE[action] || 'info';
export const settlementText = (record) => (record.option === 'Pay now'
  ? `Pay now${record.method ? ` · ${record.method}` : ''}`
  : 'Next installment');
