const mongoose = require('mongoose');

const courseSchema = new mongoose.Schema(
  {
    // Codes are stored exactly as in the curriculum sheet, e.g. "CSEN 102", "CHEMp 102"
    code: { type: String, required: true, unique: true, trim: true },
    name: { type: String, required: true },
    creditHours: { type: Number, required: true },
    lectureHours: { type: Number, default: 0 },  // 2 hours = 1 lecture
    tutorialHours: { type: Number, default: 0 }, // 2 hours = 1 tutorial
    labHours: { type: Number, default: 0 },      // 2 hours = 1 lab
    totalHours: { type: Number, default: 0 },
    type: { type: String, enum: ['core', 'elective', 'huma'], required: true },
    faculty: { type: String, default: 'MET' },
    majors: [{ type: String, enum: ['CS', 'DMET'] }],
    recommendedSemester: Number,
    recommendedSemesterByMajor: {
      CS: { type: Number, min: 1, max: 10 },
      DMET: { type: Number, min: 1, max: 10 },
    },
    offeringSeason: [{ type: String, enum: ['Winter', 'Spring', 'Summer'] }],
    prerequisites: [String], // course codes
  },
  { timestamps: true }
);

module.exports = mongoose.model('Course', courseSchema);
