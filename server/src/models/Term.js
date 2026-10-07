const mongoose = require('mongoose');

// Req 16, 17 - Member 6
const termSchema = new mongoose.Schema(
  {
    // e.g. "2026/2027"; the controller checks that the second year follows the first
    academicYear: { type: String, required: true, trim: true, match: /^\d{4}\/\d{4}$/ },
    name: { type: String, enum: ['Winter', 'Spring', 'Summer'], required: true },
    termStart: { type: Date, required: true },
    termEnd: { type: Date, required: true },
    teachingStart: { type: Date, required: true },
    teachingEnd: { type: Date, required: true },
    advisingDeadline: { type: Date, required: true },
    swapDeadline: { type: Date, required: true }, // normal-student whole-schedule swap
  },
  { timestamps: true }
);

// Only one Winter / Spring / Summer term per academic year
termSchema.index({ academicYear: 1, name: 1 }, { unique: true });

// For actions that are blocked after a deadline (swaps, preferences, slot changes...):
//   if (!term.isBeforeDeadline('advisingDeadline')) return res.status(403).json(...)
termSchema.methods.isBeforeDeadline = function (field, now = new Date()) {
  return Boolean(this[field]) && now <= this[field];
};

module.exports = mongoose.model('Term', termSchema);
