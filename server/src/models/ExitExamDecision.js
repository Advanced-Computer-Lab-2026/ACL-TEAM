const mongoose = require('mongoose');

const exitExamDecisionSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
    courseCode: { type: String, required: true, trim: true },
    decision: { type: String, enum: ['Passed', 'Failed'], required: true },
    decidedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    note: { type: String, trim: true, default: '' },
    decidedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

module.exports = mongoose.model('ExitExamDecision', exitExamDecisionSchema);
