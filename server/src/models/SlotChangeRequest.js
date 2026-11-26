const mongoose = require('mongoose');

const slotChangeRequestSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    draft: { type: mongoose.Schema.Types.ObjectId, ref: 'AdvisingScheduleDraft' },
    term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term' },
    offering: { type: mongoose.Schema.Types.ObjectId, ref: 'CourseOffering' },
    currentSlot: mongoose.Schema.Types.ObjectId,
    replacementSlot: mongoose.Schema.Types.ObjectId,
    // The one replacement session the student picked on their schedule, if they picked one.
    requestedSlot: mongoose.Schema.Types.ObjectId,
    requestedSlotSnapshot: mongoose.Schema.Types.Mixed,
    currentSlotSnapshot: mongoose.Schema.Types.Mixed,
    replacementSlotSnapshot: mongoose.Schema.Types.Mixed,
    courseCode: { type: String, required: true, trim: true, uppercase: true },
    slotType: { type: String, enum: ['Lecture', 'Tutorial', 'Lab'], default: 'Tutorial' },
    fromGroupNumber: { type: Number, default: null },
    toGroupNumber: { type: Number, default: null, min: 1 },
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

slotChangeRequestSchema.index({ student: 1, draft: 1, currentSlot: 1 }, { unique: true, partialFilterExpression: { status: 'Pending', currentSlot: { $exists: true } } });

module.exports = mongoose.model('SlotChangeRequest', slotChangeRequestSchema);

