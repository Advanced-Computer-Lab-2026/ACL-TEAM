const validate = require('./validateAdvisingDraft');
const { bachelorCoverage } = require('./bachelorProjectRules');

module.exports = function processingRules(draft, context) {
  const validation = validate(draft, context);
  const issues = [...validation.issues];
  const add = (code, message) => issues.push({ code, message });
  if (draft?.processedAt || draft?.status === 'Processed') add('ALREADY_PROCESSED', 'This schedule has already been processed.');
  if (draft?.reviewRequiredAfterReopen || draft?.status === 'Reopened') add('REVIEW_REQUIRED_AFTER_REOPEN', 'Validate the reopened draft and mark it Ready for Student Review before processing again.');
  if (draft?.status === 'Pending Approval') add('APPROVAL_REQUIRED', 'Resolve the required schedule approval before processing.');
  if (context.pendingSlotRequests?.length) add('PENDING_SLOT_CHANGES', `Resolve or withdraw all ${context.pendingSlotRequests.length} pending slot-change requests before processing.`);
  const project = draft?.bachelorProject;
  if (draft?.settlementDecision === 'Rejected') add('SETTLEMENT_REJECTED', 'Resolve the rejected settlement before processing.');
  if (project) {
    for (const course of bachelorCoverage(draft, context.extraRequests, context.courseByCode)) {
      if (!course.settled) add('PAYMENT_CHOICE_REQUIRED', `Pay or defer all extra-hours charges for ${course.code} taken with the bachelor project before processing.`);
    }
  }
  const codes = new Set((draft?.courses || []).map((c) => c.courseCode));
  const resolvedExtraPayment = (context.extraRequests || []).some((r) => r.decision?.status === 'Approved'
    && r.items?.some((item) => codes.has(item.code)) && ['Paid', 'Deferred to Next Installment'].includes(r.settlement?.status));
  if (validation.hours?.extraHoursUsed > 0 && !resolvedExtraPayment && !draft.paymentChoice
    && !['Approved', 'Deferred'].includes(draft.settlementDecision)) {
    add('PAYMENT_CHOICE_REQUIRED', 'Choose how to pay the approved extra-hour charges before processing.');
  }
  for (const request of context.extraRequests || []) {
    const relevant = request.items?.some((item) => codes.has(item.code) || item.code === project?.courseCode);
    if (!relevant) continue;
    const status = request.decision?.status;
    // Withdrawn requests no longer seek an approval; the live credit-hour
    // validator still rejects a draft that needs unapproved extra hours.
    if (status === 'Withdrawn') continue;
    if (status !== 'Approved') {
      add('EXTRA_HOURS_APPROVAL_REQUIRED', `Resolve extra-hours request ${request.code}: ${status || 'Pending'}.`);
    } else if (!['Paid', 'Deferred to Next Installment'].includes(request.settlement?.status)) {
      add('EXTRA_HOURS_PAYMENT_REQUIRED', `Complete a payment or next-installment choice for extra-hours request ${request.code}.`);
    }
  }
  return { canProcess: issues.length === 0, issues };
};
