const mongoose = require('mongoose');
const User = require('../models/User');
const AdvisingScheduleDraft = require('../models/AdvisingScheduleDraft');
const ExtraHoursRequest = require('../models/ExtraHoursRequest');
const FinancialRecord = require('../models/FinancialRecord');
const FinancialReversalRequest = require('../models/FinancialReversalRequest');
const WalletTransaction = require('../models/WalletTransaction');
const ROLES = require('../constants/roles');
const { NOTIFICATION_CATEGORIES } = require('../constants/notifications');
const { notifyPaymentSettlement } = require('../services/notificationService');
const notify = require('../utils/notify');

// Req 102 - Member 6 (Coordinator / Administrator): refund a paid extra-hours charge to the
// student's wallet, or cancel an unpaid deferred charge so it is removed from the next
// installment without crediting the wallet. Either way the related extra hours and the courses
// they added that have no slots yet are revoked, and the reversal is kept on the record.
// A student's reversal request (extraHoursSettlementController.requestReversal) is approved by
// doing the reversal, or rejected with a note.

const REVERSALS = {
  Paid: { kind: 'Refund', status: 'Refunded', dateField: 'refundedAt', settlement: 'Refunded' },
  Outstanding: { kind: 'Cancellation', status: 'Cancelled', dateField: 'cancelledAt', settlement: 'Cancelled' },
};
// Written to the request history by the settlement flow when the hours could not be added to a draft
const NOT_APPLIED_ACTION = 'Hours active';

class ReversalError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
const fail = (res, err, fallback) => {
  if (err instanceof ReversalError) return res.status(err.status).json({ message: err.message, ...err.extra });
  console.error(`${fallback}:`, err.message);
  return res.status(500).json({ message: fallback });
};

const readReason = (body) => {
  const reason = typeof body?.reason === 'string' ? body.reason.trim() : '';
  if (reason.length < 5 || reason.length > 1000) {
    throw new ReversalError(400, 'Give a reason of 5 to 1000 characters', { errors: { reason: 'Write 5 to 1000 characters' } });
  }
  return reason;
};

// Takes back the approved hours from the student's draft and removes the extra (non-repeated)
// courses that have no slots yet. Repeated courses stay: failed courses are mandatory anyway.
// A processed schedule is final and is not changed here.
async function revokeExtraHours(request) {
  const draft = await AdvisingScheduleDraft.findOne({ student: request.student }).select('status processedAt courses');
  if (!draft) return { hoursRevoked: 0, removed: [], kept: [], note: 'The student has no draft schedule.' };
  if (draft.status === 'Processed' || draft.processedAt) {
    return { hoursRevoked: 0, removed: [], kept: [], note: 'The schedule is already processed; the Advisor must reopen it to remove the courses.' };
  }

  const neverApplied = (request.history || []).some((h) => h.action === NOT_APPLIED_ACTION);
  const hours = neverApplied ? 0 : request.requestedHours || 0;
  if (hours) {
    await AdvisingScheduleDraft.updateOne({ _id: draft._id }, [
      { $set: { approvedExtraHours: { $max: [0, { $subtract: [{ $ifNull: ['$approvedExtraHours', 0] }, hours] }] } } },
    ]);
  }

  const extraCodes = new Set((request.items || []).filter((i) => !i.repeated).map((i) => i.code.toUpperCase()));
  const matching = (draft.courses || []).filter((c) => extraCodes.has(String(c.courseCode).toUpperCase()) && !c.mandatory);
  const removable = matching.filter((c) => !(c.assignedSlots || []).length).map((c) => c.courseCode);
  const kept = matching.filter((c) => (c.assignedSlots || []).length).map((c) => c.courseCode);
  if (removable.length) {
    await AdvisingScheduleDraft.updateOne(
      { _id: draft._id },
      { $pull: { courses: { courseCode: { $in: removable }, mandatory: { $ne: true }, assignedSlots: { $size: 0 } } } }
    );
  }
  return {
    hoursRevoked: hours,
    removed: removable,
    kept,
    note: kept.length ? `${kept.join(', ')} already ${kept.length === 1 ? 'has' : 'have'} slots; the Advisor must remove ${kept.length === 1 ? 'it' : 'them'}.` : null,
  };
}

// The reversal itself. Only one caller can claim a record, so it can never be refunded twice.
async function reverse(record, reason, staff) {
  const plan = REVERSALS[record.status];
  if (!plan) {
    throw new ReversalError(409, record.status === 'Refunded' || record.status === 'Cancelled'
      ? `This record was already ${record.status.toLowerCase()}`
      : `A ${record.status.toLowerCase()} record cannot be refunded or cancelled`);
  }
  const now = new Date();
  const claimed = await FinancialRecord.findOneAndUpdate(
    { _id: record._id, status: record.status },
    { $set: { status: plan.status, [plan.dateField]: now, reversal: { kind: plan.kind, reason, by: staff._id, at: now } } },
    { new: true }
  );
  if (!claimed) throw new ReversalError(409, 'This record was changed by someone else meanwhile. Reload it and try again.');

  let balanceAfter = null;
  if (plan.kind === 'Refund') {
    let credited = null;
    try {
      credited = await User.findOneAndUpdate({ _id: record.student }, { $inc: { walletBalance: record.amount } }, { new: true })
        .select('walletBalance');
      if (!credited) throw new Error('student not found');
      const tx = await WalletTransaction.create({
        student: record.student, type: 'refund', amount: record.amount, balanceAfter: credited.walletBalance, reference: record.reference,
      });
      await FinancialRecord.updateOne({ _id: record._id }, { $set: { 'reversal.walletTransaction': tx._id } });
      balanceAfter = credited.walletBalance;
    } catch (err) {
      // Never keep a refunded record without the money, or the money without the record
      if (credited) await User.updateOne({ _id: record.student }, { $inc: { walletBalance: -record.amount } });
      await FinancialRecord.updateOne(
        { _id: record._id, status: plan.status },
        { $set: { status: record.status }, $unset: { [plan.dateField]: 1, reversal: 1 } }
      );
      throw new ReversalError(500, 'The refund could not be credited to the wallet, so nothing was changed. Try again.');
    }
  }

  const request = await ExtraHoursRequest.findById(record.request);
  let revoked = { hoursRevoked: 0, removed: [], kept: [], note: null };
  if (request) {
    const wasActive = request.hoursActive;
    await ExtraHoursRequest.updateOne(
      { _id: request._id },
      {
        $set: { hoursActive: false, 'settlement.status': plan.settlement },
        $push: { history: { action: plan.kind === 'Refund' ? 'Refunded' : 'Deferred charge cancelled', by: staff._id, note: reason, at: now } },
      }
    );
    if (wasActive) {
      try {
        revoked = await revokeExtraHours(request);
      } catch (err) {
        console.error('Could not revoke the extra hours from the draft:', err.message);
        revoked.note = 'The extra hours could not be removed from the draft automatically; the Advisor must update it.';
      }
    }
  }

  // A student's pending request for this record is now answered
  await FinancialReversalRequest.updateMany({ record: record._id, status: 'Pending' }, { $set: { status: 'Approved' } });

  const student = await User.findById(record.student).select('fullName role');
  try {
    if (plan.kind === 'Refund') {
      await notifyPaymentSettlement(
        { ...(student?.toObject?.() || {}), _id: record.student, role: ROLES.ADVISING_STUDENT },
        { eventType: 'refund', amount: record.amount, reference: `${record.requestCode} · ${record.reference}`, balanceAfter, recordStudentId: record.student }
      );
    } else {
      await notify([{
        user: record.student, role: ROLES.ADVISING_STUDENT, category: NOTIFICATION_CATEGORIES.DEFERRED_CHARGE, type: 'info',
        message: `Your deferred charge of ${record.amount} EGP for ${record.requestCode} (${record.reference}) was cancelled and removed from the ${record.installment || 'next installment'}. The related extra hours are no longer active.`,
      }]);
    }
  } catch (err) {
    console.error('Could not notify the student of the reversal:', err.message);
  }

  return { plan, balanceAfter, revoked };
}

// POST /api/financial-records/:id/reverse   body: { reason }
// Refunds a Paid record or cancels an Outstanding deferred charge.
exports.reverseRecord = async (req, res) => {
  try {
    const reason = readReason(req.body);
    const id = String(req.params.id || '');
    const record = mongoose.isValidObjectId(id) ? await FinancialRecord.findById(id) : null;
    if (!record) throw new ReversalError(404, 'Financial record not found');

    const { plan, balanceAfter, revoked } = await reverse(record, reason, req.user);
    const done = plan.kind === 'Refund'
      ? `Refunded ${record.amount} EGP to the student's wallet`
      : `Cancelled the deferred charge of ${record.amount} EGP`;
    const hours = revoked.hoursRevoked ? ` and revoked ${revoked.hoursRevoked} extra hour${revoked.hoursRevoked === 1 ? '' : 's'}` : '';
    return res.json({
      message: `${done}${hours}.${revoked.note ? ` ${revoked.note}` : ''}`,
      status: plan.status,
      balanceAfter,
      revoked,
    });
  } catch (err) {
    return fail(res, err, 'Could not reverse the financial record');
  }
};

// POST /api/financial-records/reversal-requests/:requestId/reject   body: { reason }
// Rejects a student's pending reversal request; the record stays as it is.
exports.rejectReversalRequest = async (req, res) => {
  try {
    const reason = readReason(req.body);
    const id = String(req.params.requestId || '');
    const rejected = mongoose.isValidObjectId(id)
      ? await FinancialReversalRequest.findOneAndUpdate({ _id: id, status: 'Pending' }, { $set: { status: 'Rejected' } }, { new: true })
      : null;
    if (!rejected) {
      const exists = mongoose.isValidObjectId(id) && await FinancialReversalRequest.exists({ _id: id });
      throw new ReversalError(exists ? 409 : 404, exists ? 'This reversal request was already answered' : 'Reversal request not found');
    }

    await ExtraHoursRequest.updateOne(
      { _id: rejected.request },
      { $push: { history: { action: `${rejected.kind} request rejected`, by: req.user._id, note: reason, at: new Date() } } }
    );
    await notify([{
      user: rejected.student, role: ROLES.ADVISING_STUDENT, type: 'warning',
      message: `Your ${rejected.kind.toLowerCase()} request for ${rejected.requestCode} (${rejected.recordReference}) was rejected: ${reason}`,
    }]);
    return res.json({ message: `${rejected.kind} request rejected. The record was not changed.` });
  } catch (err) {
    return fail(res, err, 'Could not reject the reversal request');
  }
};

exports.revokeExtraHours = revokeExtraHours;
