const mongoose = require('mongoose');
const { PRICE_PER_HOUR, DECISIONS, SETTLEMENT_OPTIONS, SETTLEMENT_STATUSES } = require('../constants/extraHours');

// An Advisor's request for extra credit hours for one advising student (req 83).
// Created and decided by the extra-hours flow (Member 4, reqs 83-87, 95, 96); settled by the
// student (Member 2, reqs 88-94, 97); listed, refunded or cancelled through financial
// records (Member 6, reqs 98-102, 127). Prices are stored per course so later price changes
// never alter an existing request.

const itemSchema = new mongoose.Schema(
  {
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
    code: { type: String, required: true },
    name: { type: String, required: true },
    creditHours: { type: Number, required: true, min: 1 },
    repeated: { type: Boolean, default: false }, // failed / unattended before -> repeated-course price
    pricePerHour: { type: Number, min: 0 },
    subtotal: { type: Number, min: 0 },
  },
  { _id: false }
);

const historySchema = new mongoose.Schema(
  {
    action: { type: String, required: true }, // e.g. "Submitted", "Approved", "Paid", "Refunded"
    by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    note: String,
    at: { type: Date, default: Date.now },
  },
  { _id: false }
);

const extraHoursRequestSchema = new mongoose.Schema(
  {
    // Short readable id for search (req 99), e.g. "EHR-LZ3K9Q2A"
    code: { type: String, unique: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true }, // requesting Advisor
    term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term' },

    items: { type: [itemSchema], validate: [(v) => v.length > 0, 'Choose at least one course'] },
    requestedHours: { type: Number, min: 1 }, // calculated
    totalCost: { type: Number, min: 0 }, // calculated, EGP

    // Eligibility checks done when the request is made (req 83), shown to the Coordinator (req 84)
    eligibility: {
      onProbation: Boolean,
      graduatingWithinYear: Boolean,
      standardAllowance: Number,
      currentHours: Number,
      maxAllowedHours: Number,
      passed: Boolean,
      notes: [String],
    },

    decision: {
      status: { type: String, enum: DECISIONS, default: 'Pending', index: true },
      note: String,
      by: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
      at: Date,
    },

    // Empty until the Coordinator approves; then 'Awaiting Payment Choice' (reqs 87, 90)
    settlement: {
      option: { type: String, enum: [...SETTLEMENT_OPTIONS, null], default: null },
      status: { type: String, enum: [...SETTLEMENT_STATUSES, null], default: null, index: true },
    },

    // True once paid or deferred (reqs 91, 92); false again after a refund or cancellation (req 102)
    hoursActive: { type: Boolean, default: false },

    history: [historySchema],
  },
  { timestamps: true } // createdAt = submission date (req 84)
);

// Prices, subtotals and totals are always calculated, never typed in
extraHoursRequestSchema.pre('validate', function (next) {
  if (!this.code) this.code = `EHR-${Date.now().toString(36).toUpperCase()}${Math.random().toString(36).slice(2, 4).toUpperCase()}`;
  for (const item of this.items) {
    item.pricePerHour = item.repeated ? PRICE_PER_HOUR.repeated : PRICE_PER_HOUR.new;
    item.subtotal = item.pricePerHour * item.creditHours;
  }
  this.requestedHours = this.items.reduce((sum, i) => sum + i.creditHours, 0);
  this.totalCost = this.items.reduce((sum, i) => sum + i.subtotal, 0);
  next();
});

extraHoursRequestSchema.index({ createdAt: -1 });

module.exports = mongoose.model('ExtraHoursRequest', extraHoursRequestSchema);
