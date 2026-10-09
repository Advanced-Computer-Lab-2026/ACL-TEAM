const mongoose = require('mongoose');
const { validGrade } = require('../constants/grading');

// A student's registration in one course offering, plus the lecture / tutorial / lab
// slots (sub-documents of CourseOffering.slots) the student has been assigned to.
const courseRegistrationSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    offering: { type: mongoose.Schema.Types.ObjectId, ref: 'CourseOffering', required: true },
    term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', required: true },
    standardScheduleGroup: { type: mongoose.Schema.Types.ObjectId, ref: 'StandardScheduleGroup', default: null },
    // Ids of the slots inside offering.slots this student is assigned to
    assignedSlots: [{ type: mongoose.Schema.Types.ObjectId }],
    status: { type: String, enum: ['registered', 'dropped'], default: 'registered' },
    academicResult: { type: String, enum: ['passed', 'failed', 'unattended'] },
    grade: { type: String, trim: true, uppercase: true, validate: { validator: validGrade, message: 'Use a grade from the German scale (A+ through F, 0.7 through 5.0)' } },
    removalApproval: {
      approved: { type: Boolean, default: false },
      approvedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
      approvedAt: { type: Date, default: null },
      reason: { type: String, trim: true, default: '' },
    },
  },
  { timestamps: true }
);

courseRegistrationSchema.index({ student: 1, offering: 1 }, { unique: true });

module.exports = mongoose.model('CourseRegistration', courseRegistrationSchema);
