const mongoose = require('mongoose');

const componentSchema = new mongoose.Schema(
  {
    type: { type: String, enum: ['Lecture', 'Tutorial', 'Lab'], required: true },
    group: { type: String, trim: true },
    day: { type: String, enum: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'], required: true },
    startTime: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    endTime: { type: String, required: true, match: /^([01]\d|2[0-3]):[0-5]\d$/ },
    location: { type: String, trim: true, default: '' },
    instructor: { type: String, trim: true, default: '' },
  },
  { _id: false }
);

const scheduledCourseSchema = new mongoose.Schema(
  {
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course' },
    code: { type: String, required: true, trim: true },
    name: { type: String, required: true, trim: true },
    components: { type: [componentSchema], default: [] },
  },
  { _id: false }
);

const scheduleSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    term: { type: String, trim: true, default: '' },
    status: {
      type: String,
      enum: ['Draft', 'Ready for Student Review', 'Processed'],
      required: true,
    },
    isCurrent: { type: Boolean, default: true, index: true },
    courses: { type: [scheduledCourseSchema], default: [] },
  },
  { timestamps: true }
);

scheduleSchema.index({ student: 1, isCurrent: 1, updatedAt: -1 });

module.exports = mongoose.model('Schedule', scheduleSchema);
