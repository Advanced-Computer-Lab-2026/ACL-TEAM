const User = require('../models/User');
const Course = require('../models/Course');
const AdvisingScheduleDraft = require('../models/AdvisingScheduleDraft');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const FinancialRecord = require('../models/FinancialRecord');
const FinancialReversalRequest = require('../models/FinancialReversalRequest');
const WalletTransaction = require('../models/WalletTransaction');
const ROLES = require('../constants/roles');
const { SETTLEABLE_STATUSES } = require('../constants/extraHours');
const { buildReceipt, renderReceiptHtml, receiptKind } = require('../utils/extraHoursReceipt');
const { notifyPaymentSettlement, notifyCoordinators } = require('../services/notificationService');
const stripe = require('../services/stripeCheckout');

// Reqs 88-94 - Advising Student: settle an approved extra-hours request.
//   Pay now by Wallet (91) or by card through Stripe Checkout in test mode (92, 93), or add the amount to the next
//   university installment (94). Until the student confirms one of them the request stays
//   "Awaiting Payment Choice" and nothing is activated. The extra hours and their courses are
//   activated only when the request is claimed as paid or deferred, and the claim is a single
//   conditional update, so a request can never be paid or deferred twice.
// Card numbers, CVVs and gateway passwords are never accepted, stored or logged: the sandbox
// gateway only reports an outcome.

const OBJECT_ID = /^[a-f\d]{24}$/i;
const CARD_FIELDS = /(card|cvv|cvc|expir|password|secret|^pan$)/i;
const CATEGORIES = ['core', 'elective', 'huma'];

class SettlementError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const fail = (res, err, fallback) => {
  if (err instanceof SettlementError) return res.status(err.status).json({ message: err.message, ...err.extra });
  if (err instanceof stripe.GatewayError) return res.status(err.status).json({ message: err.message });
  console.error(`${fallback}:`, err.message);
  return res.status(500).json({ message: fallback });
};

const recordRow = (record) => ({
  _id: record._id,
  reference: record.reference,
  option: record.option,
  method: record.method || null,
  amount: record.amount,
  installment: record.installment || null,
  status: record.status,
  relevantDate: record.refundedAt || record.cancelledAt || record.paidAt || record.failedAt || record.deferredAt || record.createdAt,
});

// "Spring 2026/2027 installment": the installment after the request's term
function nextInstallmentLabel(term) {
  if (!term?.name || !/^\d{4}\/\d{4}$/.test(term.academicYear || '')) return 'Next university installment';
  const [start, end] = term.academicYear.split('/').map(Number);
  if (term.name === 'Winter') return `Spring ${start}/${end} installment`;
  if (term.name === 'Spring') return `Summer ${start}/${end} installment`;
  return `Winter ${start + 1}/${end + 1} installment`;
}

// Gateway failures and cancellations leave the request payable again (req 93). A request whose
// payment or charge was reversed by a Coordinator (req 102) is not settled again by the student.
function isSettleable(request, records = []) {
  if (!request || request.decision?.status !== 'Approved' || request.hoursActive) return false;
  if (!SETTLEABLE_STATUSES.includes(request.settlement?.status)) return false;
  return !records.some((record) => record.reversal?.kind);
}

async function loadOwnRequest(req) {
  const id = String(req.params.id || '');
  const found = OBJECT_ID.test(id)
    ? await ExtraHoursRequest.findOne({ _id: id, student: req.user._id })
      .populate('term', 'name academicYear')
      .lean()
    : null;
  if (!found) throw new SettlementError(404, 'Extra-hours request not found');
  if (found.decision?.status !== 'Approved') {
    throw new SettlementError(409, 'Only a request approved by the Coordinator can be paid');
  }
  return found;
}

async function assertSettleable(request) {
  const records = await FinancialRecord.find({ request: request._id }).select('reversal').lean();
  if (!isSettleable(request, records)) {
    const status = request.settlement?.status;
    throw new SettlementError(409, request.hoursActive || ['Paid', 'Deferred to Next Installment'].includes(status)
      ? 'This request has already been settled'
      : `This request can no longer be paid (${status || 'not approved'})`);
  }
}

function requireConfirmation(req) {
  if (req.body?.confirm !== true) {
    throw new SettlementError(400, 'Confirm your choice to continue. Nothing is paid or activated until you confirm.');
  }
}

function rejectCardData(body) {
  const stack = [body];
  while (stack.length) {
    const value = stack.pop();
    if (value && typeof value === 'object') {
      for (const [key, inner] of Object.entries(value)) {
        if (CARD_FIELDS.test(key)) {
          throw new SettlementError(400, 'Card details are never sent to this system. Enter them only on the payment gateway.');
        }
        stack.push(inner);
      }
    }
  }
}

// Only one caller can win this conditional update, which is what stops double activation.
function claim(request, student, set, history) {
  return ExtraHoursRequest.findOneAndUpdate(
    {
      _id: request._id,
      student: student._id,
      'decision.status': 'Approved',
      hoursActive: false,
      'settlement.status': { $in: SETTLEABLE_STATUSES },
    },
    { $set: { ...set, hoursActive: true }, $push: { history: { ...history, by: student._id, at: new Date() } } },
    { new: true }
  ).lean();
}

// Puts a claimed request back where it was when a later step of the payment failed
function release(request) {
  return ExtraHoursRequest.updateOne(
    { _id: request._id, hoursActive: true },
    {
      $set: {
        'settlement.option': request.settlement?.option || null,
        'settlement.status': request.settlement?.status || 'Awaiting Payment Choice',
        hoursActive: false,
      },
      $pop: { history: 1 },
    }
  );
}

// An open gateway checkout is dropped when the student settles another way
function closeOpenCheckouts(request) {
  return FinancialRecord.updateMany(
    { request: request._id, method: 'Gateway', status: 'Pending' },
    { $set: { status: 'Cancelled', cancelledAt: new Date() } }
  );
}

// Adds the approved hours to the student's draft and the courses to its course list. It runs
// only for the caller that claimed the request. A processed draft cannot take new courses.
async function activateExtraHours(request) {
  const draft = await AdvisingScheduleDraft.findOne({ student: request.student })
    .select('status processedAt').lean();
  if (!draft || draft.status === 'Processed' || draft.processedAt) {
    return { applied: false, reason: draft ? 'The schedule is already processed' : 'The student has no draft schedule yet' };
  }
  await AdvisingScheduleDraft.updateOne({ _id: draft._id }, { $inc: { approvedExtraHours: request.requestedHours } });
  const courses = await Course.find({ _id: { $in: request.items.map((item) => item.course) } })
    .select('code name type creditHours').lean();
  const byId = new Map(courses.map((course) => [String(course._id), course]));
  for (const item of request.items) {
    const course = byId.get(String(item.course));
    if (!course) continue;
    await AdvisingScheduleDraft.updateOne(
      { _id: draft._id, 'courses.courseCode': { $ne: item.code.toUpperCase() } },
      {
        $push: {
          courses: {
            course: course._id,
            courseCode: item.code,
            courseName: course.name,
            category: CATEGORIES.includes(course.type) ? course.type : 'core',
            creditHours: course.creditHours,
            assignedSlots: [],
            mandatory: Boolean(item.repeated),
          },
        },
      }
    );
  }
  return { applied: true };
}

async function safeActivate(request) {
  try {
    const result = await activateExtraHours(request);
    if (!result.applied) {
      await ExtraHoursRequest.updateOne({ _id: request._id }, { $push: { history: { action: 'Hours active', note: `${result.reason}; the Advisor adds the courses when the draft is open.`, at: new Date() } } });
    }
    return result;
  } catch (err) {
    console.error('Could not add the extra hours to the draft schedule:', err.message);
    return { applied: false, reason: err.message };
  }
}

async function notifySettlement(student, eventType, request, record, balanceAfter) {
  try {
    await notifyPaymentSettlement(
      { ...student, role: ROLES.ADVISING_STUDENT },
      { eventType, amount: record.amount, reference: `${request.code} · ${record.reference}`, balanceAfter, recordStudentId: student._id }
    );
  } catch (err) {
    console.error('Could not notify the student of the settlement:', err.message);
  }
}

// POST /api/extra-hours-requests/:id/settle/wallet  body: { confirm: true }
exports.payWithWallet = async (req, res) => {
  try {
    requireConfirmation(req);
    const request = await loadOwnRequest(req);
    await assertSettleable(request);
    const total = request.totalCost;

    const current = await User.findById(req.user._id).select('walletBalance').lean();
    if (!current || (current.walletBalance || 0) < total) {
      throw new SettlementError(400, `Your wallet balance (${current?.walletBalance || 0} EGP) is not enough for ${total} EGP. Choose the gateway or the next installment instead.`, { balance: current?.walletBalance || 0, required: total });
    }

    const claimed = await claim(request, req.user,
      { 'settlement.option': 'Pay now', 'settlement.status': 'Paid' },
      { action: 'Paid', note: 'Paid in full from the wallet.' });
    if (!claimed) throw new SettlementError(409, 'This request has already been settled');

    // The balance is checked inside the same update that deducts it, so it can never go below zero
    const debited = await User.findOneAndUpdate(
      { _id: req.user._id, walletBalance: { $gte: total } },
      { $inc: { walletBalance: -total } },
      { new: true }
    ).select('walletBalance').lean();
    if (!debited) {
      await release(request);
      throw new SettlementError(400, 'Your wallet balance changed and is no longer enough. Nothing was charged.');
    }

    let record;
    try {
      record = await FinancialRecord.create({
        request: request._id, requestCode: request.code, student: req.user._id,
        option: 'Pay now', method: 'Wallet', amount: total, status: 'Paid', paidAt: new Date(),
      });
      await WalletTransaction.create({
        student: req.user._id, type: 'payment', amount: total, balanceAfter: debited.walletBalance,
        reference: `${request.code} · ${record.reference}`,
      });
    } catch (err) {
      // Could not record the payment: give the money back and reopen the request
      await User.updateOne({ _id: req.user._id }, { $inc: { walletBalance: total } });
      await release(request);
      if (record) await FinancialRecord.deleteOne({ _id: record._id });
      throw err;
    }

    await closeOpenCheckouts(request);
    const activation = await safeActivate(claimed);
    await notifySettlement(req.user, 'payment', request, record, debited.walletBalance);
    return res.status(201).json({
      message: `${total} EGP paid from your wallet. The extra hours are now active.`,
      balance: debited.walletBalance,
      record: recordRow(record),
      activation,
    });
  } catch (err) {
    return fail(res, err, 'Could not pay for the extra hours');
  }
};

// Records how a gateway checkout ended. outcome comes from Stripe ('success' | 'failure' | 'cancel').
// Only a checkout that is still open can be finished, once.
async function finishGatewayRecord(req, request, recordId, outcome) {
  const at = new Date();
  const statusFor = { success: 'Paid', failure: 'Failed', cancel: 'Cancelled' }[outcome];
  const stamp = { success: { paidAt: at }, failure: { failedAt: at }, cancel: { cancelledAt: at } }[outcome];
  const record = await FinancialRecord.findOneAndUpdate(
    { _id: recordId, request: request._id, student: req.user._id, method: 'Gateway', status: 'Pending' },
    { $set: { status: statusFor, ...stamp } },
    { new: true }
  );
  if (!record) throw new SettlementError(409, 'This checkout is already finished or was closed. Start a new payment.');

  if (outcome === 'success') {
    const claimed = await claim(request, req.user,
      { 'settlement.option': 'Pay now', 'settlement.status': 'Paid' },
      { action: 'Paid', note: `Paid by card through Stripe (${record.reference}).` });
    if (!claimed) {
      await FinancialRecord.updateOne({ _id: record._id }, { $set: { status: 'Cancelled', cancelledAt: new Date() }, $unset: { paidAt: 1 } });
      throw new SettlementError(409, 'This request has already been settled. The card payment was not kept.');
    }
    const activation = await safeActivate(claimed);
    await notifySettlement(req.user, 'payment', request, record);
    return {
      message: `${record.amount} EGP paid by card. The extra hours are now active.`,
      outcome, record: recordRow(record), activation,
    };
  }

  // Failed or cancelled: the request stays unpaid, nothing is deducted or activated, and it can be retried
  const label = outcome === 'failure' ? 'Failed' : 'Cancelled';
  await ExtraHoursRequest.updateOne(
    { _id: request._id, hoursActive: false },
    {
      $set: { 'settlement.option': 'Pay now', 'settlement.status': label },
      $push: { history: { action: label, by: req.user._id, note: outcome === 'failure' ? 'The card payment did not go through. You can try again.' : 'You cancelled the card payment. You can try again.', at } },
    }
  );
  return {
    message: outcome === 'failure'
      ? 'The payment did not go through. Nothing was charged and the extra hours are not active. You can retry.'
      : 'Payment cancelled. Nothing was charged and the extra hours are not active. You can retry.',
    outcome, record: recordRow(record),
  };
}

const gatewayExpected = (record) => ({ amount: record.amount, metadataKey: 'recordId', id: record._id });

// POST /api/extra-hours-requests/:id/settle/gateway  body: {}
// Opens a Stripe checkout and returns its URL. The request stays unpaid until Stripe confirms.
exports.startGatewayCheckout = async (req, res) => {
  try {
    rejectCardData(req.body);
    if (!stripe.isConfigured()) throw new SettlementError(503, 'The payment gateway is not set up yet');
    let request = await loadOwnRequest(req);
    await assertSettleable(request);

    // One open checkout at a time: an older one is closed at Stripe first, or kept if it was paid
    const open = await FinancialRecord.find({ request: request._id, method: 'Gateway', status: 'Pending' }).lean();
    for (const old of open) {
      const outcome = String(old.gatewayReference || '').startsWith('cs_test_')
        ? await stripe.resolveCheckout(old.gatewayReference, gatewayExpected(old), { cancel: true }).catch(() => 'cancel')
        : 'cancel';
      if (outcome !== 'pending') await finishGatewayRecord(req, request, old._id, outcome).catch(() => null);
    }
    request = await loadOwnRequest(req);
    await assertSettleable(request);

    const record = await FinancialRecord.create({
      request: request._id, requestCode: request.code, student: req.user._id,
      option: 'Pay now', method: 'Gateway', amount: request.totalCost, status: 'Pending',
    });
    let session;
    try {
      session = await stripe.createCheckout({
        amount: record.amount,
        name: `Extra hours ${request.code}`,
        description: `${request.requestedHours} extra credit hours`,
        returnPath: `/advising-student/extra-hours/${request._id}`,
        reference: String(record._id),
        metadata: { kind: 'extra_hours', recordId: String(record._id), requestCode: request.code },
        idempotencyKey: `extra-hours-${record._id}`,
      });
    } catch (err) {
      await FinancialRecord.deleteOne({ _id: record._id, status: 'Pending' }); // it never reached Stripe
      throw err;
    }
    record.gatewayReference = session.id;
    await record.save();
    return res.status(201).json({
      message: 'Opening Stripe checkout',
      record: recordRow(record),
      checkout: { provider: 'Stripe', url: session.url, recordId: record._id, amount: record.amount, currency: 'EGP' },
    });
  } catch (err) {
    return fail(res, err, 'Could not open the payment gateway');
  }
};

// POST /api/extra-hours-requests/:id/settle/gateway/complete  body: { recordId, cancel }
// Called when Stripe sends the student back. The result comes from Stripe, not from the browser;
// cancel only says the student used Stripe's back link, so the checkout is closed.
exports.completeGatewayCheckout = async (req, res) => {
  try {
    rejectCardData(req.body);
    const recordId = String(req.body?.recordId || '').trim();
    if (!OBJECT_ID.test(recordId)) throw new SettlementError(400, 'Unknown checkout');

    const request = await loadOwnRequest(req);
    const record = await FinancialRecord.findOne({ _id: recordId, request: request._id, student: req.user._id, method: 'Gateway' }).lean();
    if (!record || !record.gatewayReference) throw new SettlementError(404, 'Unknown checkout');
    if (record.status !== 'Pending') {
      // Coming back to the page again: report what was already recorded
      const done = { Paid: 'This card payment went through. The extra hours are active.', Failed: 'The payment did not go through. Nothing was charged.' };
      return res.json({ message: done[record.status] || 'This checkout was closed. Nothing was charged.', record: recordRow(record) });
    }

    const outcome = await stripe.resolveCheckout(record.gatewayReference, gatewayExpected(record), { cancel: req.body?.cancel === true });
    if (outcome === 'pending') {
      return res.status(202).json({ message: 'Stripe has not confirmed this payment yet. Check again in a moment.', record: recordRow(record) });
    }
    return res.json(await finishGatewayRecord(req, request, record._id, outcome));
  } catch (err) {
    return fail(res, err, 'Could not finish the gateway payment');
  }
};

// POST /api/extra-hours-requests/:id/settle/installment  body: { confirm: true }
exports.deferToInstallment = async (req, res) => {
  try {
    requireConfirmation(req);
    const request = await loadOwnRequest(req);
    await assertSettleable(request);

    const claimed = await claim(request, req.user,
      { 'settlement.option': 'Next installment', 'settlement.status': 'Deferred to Next Installment' },
      { action: 'Deferred to Next Installment', note: 'The amount was added to the next university installment.' });
    if (!claimed) throw new SettlementError(409, 'This request has already been settled');

    let record;
    try {
      // A deferred charge never touches the wallet or the gateway
      record = await FinancialRecord.create({
        request: request._id, requestCode: request.code, student: req.user._id,
        option: 'Next installment', amount: request.totalCost, status: 'Outstanding',
        installment: nextInstallmentLabel(request.term), deferredAt: new Date(),
      });
    } catch (err) {
      await release(request);
      throw err;
    }

    await closeOpenCheckouts(request);
    const activation = await safeActivate(claimed);
    await notifySettlement(req.user, 'deferred_charge', request, record);
    return res.status(201).json({
      message: `${record.amount} EGP added to the ${record.installment}. The extra hours are now active.`,
      record: recordRow(record),
      activation,
    });
  } catch (err) {
    return fail(res, err, 'Could not defer the extra-hours payment');
  }
};

// GET /api/extra-hours-requests/:id/receipt?record=<id>&format=json|html
// The Paid Receipt (Pay now) or the Deferred-Payment Confirmation (Next installment).
exports.receipt = async (req, res) => {
  try {
    const request = await loadOwnRequest(req);
    const recordId = String(req.query?.record || '').trim();
    const records = await FinancialRecord.find({ request: request._id, ...(OBJECT_ID.test(recordId) ? { _id: recordId } : {}) })
      .sort({ createdAt: -1 }).lean();
    const record = records.find((item) => receiptKind(item));
    if (!record) throw new SettlementError(404, 'There is no receipt or deferred-payment confirmation for this request yet');
    const student = await User.findById(req.user._id).select('fullName studentId email major').lean();
    const receipt = buildReceipt({ request, record, student });

    if (req.query?.format === 'html') {
      const file = `${receipt.kind === 'paid_receipt' ? 'paid-receipt' : 'deferred-payment-confirmation'}-${receipt.reference}.html`;
      res.set({
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Disposition': `attachment; filename="${file}"`,
      });
      return res.send(renderReceiptHtml(receipt));
    }
    return res.json({ receipt });
  } catch (err) {
    return fail(res, err, 'Could not load the receipt');
  }
};

// POST /api/extra-hours-requests/records/:recordId/reversal-request  body: { reason }
// The student asks for a refund (paid) or a cancellation (unpaid deferred charge); the Coordinators are notified.
exports.requestReversal = async (req, res) => {
  try {
    const recordId = String(req.params.recordId || '');
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
    if (reason.length < 5 || reason.length > 1000) {
      throw new SettlementError(400, 'Explain why you need this reversal (5–1000 characters)', { errors: { reason: 'Write 5 to 1000 characters' } });
    }
    const record = OBJECT_ID.test(recordId) ? await FinancialRecord.findOne({ _id: recordId, student: req.user._id }).lean() : null;
    if (!record) throw new SettlementError(404, 'Payment record not found');
    const kind = record.status === 'Paid' ? 'Refund' : record.status === 'Outstanding' ? 'Cancellation' : null;
    if (!kind) throw new SettlementError(409, `A ${record.status.toLowerCase()} record cannot be reversed`);
    if (await FinancialReversalRequest.exists({ record: record._id, status: 'Pending' })) {
      throw new SettlementError(409, 'A reversal request for this record is already waiting for the Coordinator');
    }
    const created = await FinancialReversalRequest.create({
      record: record._id, request: record.request, requestCode: record.requestCode,
      recordReference: record.reference, student: req.user._id, kind, reason,
    });
    await notifyCoordinators('financial_reversal', req.user, {
      entityId: created._id, detail: `${kind.toLowerCase()} of ${record.amount} EGP for ${record.requestCode} (${record.reference})`,
    });
    return res.status(201).json({ message: `${kind} request sent to the Coordinator.`, reversalRequest: created });
  } catch (err) {
    return fail(res, err, 'Could not send the reversal request');
  }
};

exports.isSettleable = isSettleable;
exports.nextInstallmentLabel = nextInstallmentLabel;
exports.SettlementError = SettlementError;
