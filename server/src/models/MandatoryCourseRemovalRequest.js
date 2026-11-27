const mongoose = require('mongoose');
const { REMOVAL_REASON_TYPES } = require('../constants/advising');

const mandatoryCourseRemovalRequestSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
    // Catalogue codes are stored as they are (PHYSp 301 is mixed case).
    courseCode: { type: String, required: true, trim: true },
    reasonType: { type: String, enum: REMOVAL_REASON_TYPES, required: true },
    relatedCourseCode: { type: String, trim: true, default: '' },
    reason: { type: String, required: true, trim: true },
    status: { type: String, enum: ['Pending', 'Approved', 'Rejected'], default: 'Pending' },
    responseNote: { type: String, trim: true, default: '' },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
  },
  { timestamps: { createdAt: 'submittedAt', updatedAt: 'updatedAt' } }
);

module.exports = mongoose.model('MandatoryCourseRemovalRequest', mandatoryCourseRemovalRequestSchema);
