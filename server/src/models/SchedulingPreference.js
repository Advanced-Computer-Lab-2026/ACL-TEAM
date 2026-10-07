const mongoose = require('mongoose');
const { DAYS, TYPES, GROUP_TYPES, MAX_NOTE } = require('../constants/preferences');

// One preference. Which fields are used depends on `type`:
//   preferredDay / avoidedDay / dayOff -> day
//   preferredTime / avoidedTime        -> start, end ("HH:MM"), optional day
//   preferredGroup                     -> groupNumber, optional courseCode and groupType
const itemSchema = new mongoose.Schema(
  {
    type: { type: String, enum: TYPES, required: true },
    day: { type: String, enum: DAYS },
    start: String,
    end: String,
    courseCode: String,
    groupNumber: String,
    groupType: { type: String, enum: GROUP_TYPES },
  },
  { _id: false }
);

// Req 57 - one document per advising student, replaced every time they submit.
// updatedAt (from timestamps) is the "last update time" the advisor sees.
const schedulingPreferenceSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    items: [itemSchema], // the order IS the priority: the first item matters most
    note: { type: String, maxlength: MAX_NOTE, default: '' },
  },
  { timestamps: true }
);

module.exports = mongoose.model('SchedulingPreference', schedulingPreferenceSchema);