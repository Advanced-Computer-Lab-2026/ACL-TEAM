const mongoose = require('mongoose');

const slotChangeRequestSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    courseCode: { type: String, required: true, trim: true, uppercase: true },
    slotType: { type: String, enum: ['Lecture', 'Tutorial', 'Lab'], default: 'Tutorial' },
    fromGroupNumber: { type: Number, default: null },
    toGroupNumber: { type: Number, required: true, min: 1 },
    reason: { type: String, trim: true, default: '' },
    status: {
      type: String,
      enum: ['Pending', 'Approved', 'Rejected', 'Withdrawn'],
      default: 'Pending',
    },
    responseNote: { type: String, trim: true, default: '' },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
    withdrawnAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: 'submittedAt', updatedAt: 'updatedAt' } }
);

slotChangeRequestSchema.index({ student: 1, submittedAt: -1 });
slotChangeRequestSchema.index({ advisor: 1, submittedAt: -1 });

module.exports = mongoose.model('SlotChangeRequest', slotChangeRequestSchema);

