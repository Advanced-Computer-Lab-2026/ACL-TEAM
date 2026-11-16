const mongoose = require('mongoose');

// An Advising Student's request to reverse one of their extra-hours financial records
// (refund of a paid record, or cancellation of an unpaid deferred charge). It waits for the
// Coordinator, who is notified when it is created (req 102).
const financialReversalRequestSchema = new mongoose.Schema(
  {
    record: { type: mongoose.Schema.Types.ObjectId, ref: 'FinancialRecord', required: true, index: true },
    request: { type: mongoose.Schema.Types.ObjectId, ref: 'ExtraHoursRequest', required: true },
    requestCode: { type: String, required: true },
    recordReference: { type: String, required: true },
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    kind: { type: String, enum: ['Refund', 'Cancellation'], required: true },
    reason: { type: String, required: true, trim: true, maxlength: 1000 },
    status: { type: String, enum: ['Pending', 'Approved', 'Rejected'], default: 'Pending', index: true },
  },
  { timestamps: true }
);

module.exports = mongoose.model('FinancialReversalRequest', financialReversalRequestSchema);
