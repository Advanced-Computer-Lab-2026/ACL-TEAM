const mongoose = require('mongoose');
const { SETTLEMENT_OPTIONS, PAYMENT_METHODS, RECORD_STATUSES } = require('../constants/extraHours');

// One extra-hours financial record: a payment attempt (wallet or sandbox gateway) or a
// deferred charge added to the student's next installment.
// Created by the student's settlement (Member 2, reqs 91-94, 97); listed, searched, filtered,
// refunded / cancelled and exported by Coordinators and Administrators (Member 6, reqs 98-102, 127).
// A retried gateway payment (req 93) is a new record, so failed attempts stay in the history.
// Card numbers, CVVs and gateway passwords are never stored (req 91): only the gateway's own reference.

const reversalSchema = new mongoose.Schema(
  {
    kind: { type: String, enum: ['Refund', 'Cancellation'], required: true },
    reason: String,
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    at: { type: Date, default: Date.now },
    walletTransaction: { type: mongoose.Schema.Types.ObjectId, ref: 'WalletTransaction' }, // refund credit
  },
  { _id: false }
);

const financialRecordSchema = new mongoose.Schema(
  {
    request: { type: mongoose.Schema.Types.ObjectId, ref: 'ExtraHoursRequest', required: true, index: true },
    requestCode: { type: String, required: true }, // copy of the request's code, for search (req 99)
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },

    option: { type: String, enum: SETTLEMENT_OPTIONS, required: true },
    method: {
      type: String,
      enum: [...PAYMENT_METHODS, null],
      default: null,
      required: [function () { return this.option === 'Pay now'; }, 'Pay now needs a payment method (Wallet or Gateway)'],
      validate: {
        validator(v) { return !(this.option === 'Next installment' && v); },
        message: 'A deferred charge has no payment method',
      },
    },
    amount: { type: Number, required: true, min: 0 }, // EGP

    // Transaction reference ("TXN-...") or deferred-charge reference ("DEF-..."), for receipts and search
    reference: { type: String, unique: true },
    gatewayReference: String, // sandbox gateway's id, never card data
    installment: {
      type: String, // e.g. "Spring 2026/2027 installment"
      required: [function () { return this.option === 'Next installment'; }, 'A deferred charge must name the installment it is added to'],
    },

    status: { type: String, enum: RECORD_STATUSES, required: true, index: true },
    paidAt: Date,
    failedAt: Date,
    deferredAt: Date, // deferred-payment confirmation date (req 94)
    refundedAt: Date,
    cancelledAt: Date,

    reversal: reversalSchema, // req 102: kept as history, never deleted
  },
  { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } }
);

// The date that matters for the record's current status (req 98 "relevant date", req 100 date filter)
financialRecordSchema.virtual('relevantDate').get(function () {
  return this.refundedAt || this.cancelledAt || this.paidAt || this.failedAt || this.deferredAt || this.createdAt;
});

financialRecordSchema.pre('validate', function (next) {
  if (!this.reference) {
    const prefix = this.option === 'Next installment' ? 'DEF' : 'TXN';
    this.reference = `${prefix}-${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  }
  if (!this.status) this.status = this.option === 'Next installment' ? 'Outstanding' : 'Pending';
  next();
});

financialRecordSchema.index({ createdAt: -1 });

module.exports = mongoose.model('FinancialRecord', financialRecordSchema);
