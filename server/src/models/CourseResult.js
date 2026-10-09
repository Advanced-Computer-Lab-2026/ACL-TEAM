const mongoose = require('mongoose');

// One student's result in one course in one term, with optional makeup attempts.
const courseResultSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
    term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', required: true },
    grade: { type: String, required: true },   // e.g. "A-", "F", or a number as text
    firstMakeupGrade: { type: String },        // only when the student sat the first makeup
    secondMakeupGrade: { type: String },       // only when the student sat the second makeup
  },
  { timestamps: true }
);

courseResultSchema.index({ student: 1, course: 1, term: 1 }, { unique: true });

module.exports = mongoose.model('CourseResult', courseResultSchema);