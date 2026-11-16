const mongoose = require('mongoose');

const plannedCourseSchema = new mongoose.Schema(
  {
    code: { type: String, required: true },
    name: { type: String, required: true },
    creditHours: { type: Number, required: true, min: 0 },
    prerequisites: { type: [String], default: [] },
    conditionalPrerequisites: { type: [String], default: [] },
    offeringSeasons: { type: [String], default: [] },
  },
  { _id: false }
);

const plannedTermSchema = new mongoose.Schema(
  {
    name: { type: String, enum: ['Winter', 'Spring', 'Summer'], required: true },
    academicYear: { type: String, required: true, match: /^\d{4}\/\d{4}$/ },
    creditHourLimit: { type: Number, required: true, min: 1 },
    approvedExtraHours: { type: Number, default: 0, min: 0 },
    creditHours: { type: Number, required: true, min: 0 },
    courses: { type: [plannedCourseSchema], default: [] },
  },
  { _id: false }
);

const unassignedCourseSchema = new mongoose.Schema(
  {
    code: { type: String, required: true },
    name: { type: String, required: true },
    reason: { type: String, required: true },
    creditHours: { type: Number, min: 0 },
    prerequisites: { type: [String], default: [] },
    offeringSeasons: { type: [String], default: [] },
  },
  { _id: false }
);

const coordinatorDecisionSchema = new mongoose.Schema(
  {
    decision: { type: String, enum: ['Accepted', 'Rejected', null], default: null },
    responseNote: { type: String, trim: true, default: '' },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    reviewedAt: { type: Date, default: null },
  },
  { _id: false }
);

const graduationPlanSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    status: { type: String, enum: ['Draft', 'Submitted', 'Accepted'], default: 'Draft' },
    terms: { type: [plannedTermSchema], default: [] },
    unassignedCourses: { type: [unassignedCourseSchema], default: [] },
    coordinatorDecision: { type: coordinatorDecisionSchema, default: () => ({}) },
    exitExamSubstitution: {
      courseCode: { type: String, default: null },
      decision: { type: String, enum: ['Approved', 'Passed', 'Failed', null], default: null },
    },
    assumptions: { type: [String], default: [] },
    totalCreditHours: { type: Number, required: true, min: 0 },
    remainingCourseCount: { type: Number, required: true, min: 0 },
    generatedAt: { type: Date, default: Date.now },
    submittedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('GraduationPlan', graduationPlanSchema);
