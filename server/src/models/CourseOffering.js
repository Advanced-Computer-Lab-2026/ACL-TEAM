const mongoose = require('mongoose');

// A course offering is a catalogue course delivered in one academic term (reqs 22-27).
// Shared by create/view (Member 7) and update/delete/publish (Member 6).

const SLOT_TYPES = ['Lecture', 'Tutorial', 'Lab'];
const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/; // 24-hour "HH:MM", e.g. "08:15"

// One lecture, tutorial or lab group
const slotSchema = new mongoose.Schema(
  {
    type: { type: String, enum: SLOT_TYPES, required: true },
    groupNumber: { type: Number, required: true, min: 1 },
    day: { type: String, enum: DAYS, required: true },
    startTime: { type: String, required: true, match: TIME },
    endTime: { type: String, required: true, match: TIME },
    room: { type: String, required: true, trim: true },
    maxCapacity: { type: Number, required: true, min: 1 },
    assignedCount: { type: Number, default: 0, min: 0 }, // students currently assigned
  },
  { toJSON: { virtuals: true }, toObject: { virtuals: true } }
);

// System-calculated, never stored
slotSchema.virtual('remainingCapacity').get(function () {
  return this.maxCapacity - this.assignedCount;
});

const offeringSchema = new mongoose.Schema(
  {
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
    term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', required: true }, // gives academic year + season
    instructors: [{ type: String, trim: true }],
    eligibleGroups: [
      {
        _id: false,
        major: { type: String, enum: ['CS', 'DMET'], required: true },
        semester: { type: Number, min: 1, max: 10, required: true },
      },
    ],
    published: { type: Boolean, default: false }, // only published offerings can be scheduled
    slots: [slotSchema],
  },
  { timestamps: true, toJSON: { virtuals: true }, toObject: { virtuals: true } }
);

// A course is offered at most once per term
offeringSchema.index({ course: 1, term: 1 }, { unique: true });

offeringSchema.statics.SLOT_TYPES = SLOT_TYPES;
offeringSchema.statics.DAYS = DAYS;

module.exports = mongoose.model('CourseOffering', offeringSchema);
