const mongoose = require('mongoose');

const plannedCourseSchema = new mongoose.Schema(
  {
    code: { type: String, required: true },
    name: { type: String, required: true },
    creditHours: { type: Number, required: true, min: 0 },
    prerequisites: { type: [String], default: [] },
    conditionalPrerequisites: { type: [String], default: [] },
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

const graduationPlanSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    terms: { type: [plannedTermSchema], default: [] },
    exitExamSubstitution: {
      courseCode: { type: String, default: null },
      decision: { type: String, enum: ['Passed', 'Failed', null], default: null },
    },
    assumptions: { type: [String], default: [] },
    totalCreditHours: { type: Number, required: true, min: 0 },
    remainingCourseCount: { type: Number, required: true, min: 0 },
    generatedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

module.exports = mongoose.model('GraduationPlan', graduationPlanSchema);
