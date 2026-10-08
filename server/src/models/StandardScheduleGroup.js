const mongoose = require('mongoose');

// A coordinator-owned timetable for one normal-student cohort.  The selected
// offering slots are copied into CourseRegistration records when a student is
// assigned to this group.
const templateCourseSchema = new mongoose.Schema(
  {
    offering: { type: mongoose.Schema.Types.ObjectId, ref: 'CourseOffering', required: true },
    slotIds: [{ type: mongoose.Schema.Types.ObjectId, required: true }],
  },
  { _id: false }
);

const standardScheduleGroupSchema = new mongoose.Schema(
  {
    term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', required: true },
    major: { type: String, enum: ['CS', 'DMET'], required: true },
    semester: { type: Number, min: 1, max: 10, required: true },
    // Shown to students as the destination group number.  Older imported
    // templates without it remain supported through their display name.
    groupNumber: { type: Number, min: 1 },
    name: { type: String, required: true, trim: true },
    published: { type: Boolean, default: false },
    courses: {
      type: [templateCourseSchema],
      validate: [(courses) => courses.length > 0, 'A schedule group needs at least one course'],
    },
  },
  { timestamps: true }
);

standardScheduleGroupSchema.index({ term: 1, major: 1, semester: 1, name: 1 }, { unique: true });

module.exports = mongoose.model('StandardScheduleGroup', standardScheduleGroupSchema);
