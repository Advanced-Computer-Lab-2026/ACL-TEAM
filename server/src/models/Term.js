const mongoose = require('mongoose');

const termSchema = new mongoose.Schema(
  {
    academicYear: { type: String, required: true },
    name: { type: String, enum: ['Winter', 'Spring', 'Summer'], required: true },
    termStart: Date,
    termEnd: Date,
    teachingStart: Date,
    teachingEnd: Date,
    advisingDeadline: Date,
    swapDeadline: Date,
  },
  { timestamps: true }
);

module.exports = mongoose.model('Term', termSchema);
