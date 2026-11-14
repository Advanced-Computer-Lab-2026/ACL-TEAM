// Shared by the extra-hours request pages: the Advisor's form (req 83) and the
// Coordinator's list and details (reqs 84, 85).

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
