// Shared by the extra-hours flow: request + coordinator decision (Member 4, reqs 83-87, 95, 96),
// student settlement and payments (Member 2, reqs 88-94, 97) and financial records,
// refunds and exports (Member 6, reqs 98-102, 127). Wording follows the requirements sheet.

module.exports = {
  // Req 83: repeated-course hours cost EGP 1,000 each; new-course hours EGP 800 each
  PRICE_PER_HOUR: { repeated: 1000, new: 800 },
  // Req 83: nobody may exceed 34 total hours; a student not graduating within one year may
  // add at most 3 hours above the standard allowance; probation students get no extra hours
  MAX_TOTAL_HOURS: 34,
  MAX_EXTRA_NOT_GRADUATING: 3,

  // Coordinator decision on a request (reqs 84, 86, 87); Withdrawn = by the Advisor before a decision (req 96)
  DECISIONS: ['Pending', 'Approved', 'Rejected', 'Withdrawn'],

  // Settlement of an approved request (reqs 90, 95)
  SETTLEMENT_OPTIONS: ['Pay now', 'Next installment'],
  SETTLEMENT_STATUSES: ['Awaiting Payment Choice', 'Paid', 'Deferred to Next Installment', 'Failed', 'Cancelled', 'Refunded'],

  // One financial record per payment attempt or deferred charge (reqs 91-94, 97-102)
  PAYMENT_METHODS: ['Wallet', 'Gateway'],
  // Pay now:          Pending (gateway checkout open) -> Paid | Failed | Cancelled; Paid -> Refunded
  // Next installment: Outstanding -> Cancelled (unpaid deferred charge removed from the installment)
  RECORD_STATUSES: ['Pending', 'Paid', 'Failed', 'Cancelled', 'Outstanding', 'Refunded'],

  // Sandbox gateway checkout results (req 92, 93); the gateway never returns card data
  GATEWAY_OUTCOMES: ['success', 'failure', 'cancel'],
  // Request-level states from which the student may still choose how to pay (reqs 90, 93)
  SETTLEABLE_STATUSES: ['Awaiting Payment Choice', 'Failed', 'Cancelled'],
};
