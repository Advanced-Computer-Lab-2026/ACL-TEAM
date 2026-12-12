const mongoose = require('mongoose');
const { GRADE_POINTS } = require('../constants/grading');

// Probation recovery planner: the grades a student expects in the courses they are taking now,
// with the projected cumulative GPA at the time they saved. One document per student,
// replaced on every save. It never changes the recorded GPA or the academic standing.
const gpaPlanSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    grades: [{
      _id: false,
      registration: { type: mongoose.Schema.Types.ObjectId, ref: 'CourseRegistration', required: true },
      courseCode: { type: String, required: true, trim: true },
      grade: { type: String, required: true, enum: Object.keys(GRADE_POINTS) },
    }],
    projectedGpa: { type: Number, default: null },
    projectedStanding: { type: String, enum: ['Probation', 'Good Academic Standing', null], default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('GpaPlan', gpaPlanSchema);
