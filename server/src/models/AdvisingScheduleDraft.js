const mongoose = require('mongoose');

const draftCourseSchema = new mongoose.Schema(
  {
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
    courseCode: { type: String, required: true, trim: true, uppercase: true },
    courseName: { type: String, required: true, trim: true },
    category: { type: String, enum: ['core', 'elective', 'huma'], required: true },
    creditHours: { type: Number, required: true, min: 0 },
    // Exact component assignments retained by slot selection and requests (40–48).
    assignedSlots: [{ type: mongoose.Schema.Types.ObjectId }],
    // Req 63 - failed or unattended courses picked before any other course
    mandatory: { type: Boolean, default: false },
  },
  { _id: false }
);

const bachelorProjectSchema = new mongoose.Schema(
  {
    course: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
    courseCode: { type: String, required: true, default: 'BACH 800' },
    semester: { type: String, enum: ['Winter', 'Spring'], required: true },
    creditHours: { type: Number, required: true, default: 15 },
    approvalStatus: { type: String, enum: ['Not Required', 'Pending', 'Approved', 'Rejected'], default: 'Pending' },
    paymentStatus: { type: String, enum: ['Not Required', 'Awaiting Payment Choice', 'Pending', 'Paid'], default: 'Awaiting Payment Choice' },
  },
  { _id: false }
);

const advisingScheduleDraftSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    // Reqs 63, 70, 71 - the term the courses are being chosen for
    term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', default: null },
    mandatorySelectedAt: { type: Date, default: null },
    approvedExtraHours: { type: Number, default: 0, min: 0 },
    // Req 74 - an incomplete schedule saved as a draft to continue later
    note: { type: String, trim: true, maxlength: 1000, default: '' },
    savedAt: { type: Date, default: null },
    savedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    savedByName: { type: String, default: null },
    status: { type: String, enum: ['Draft', 'Pending Approval', 'Ready for Student Review', 'Processed', 'Reopened'], default: 'Draft' },
    blockingStep: { type: String, default: 'Advisor is preparing the draft schedule' },
    preferencesSnapshot: { type: mongoose.Schema.Types.Mixed, default: null },
    courses: { type: [draftCourseSchema], default: [] },
    bachelorProject: { type: bachelorProjectSchema, default: null },
    settlementDecision: { type: String, enum: ['Pending', 'Approved', 'Deferred', 'Rejected'], default: 'Pending' },
    paymentChoice: { type: String, enum: ['Wallet', 'Bank transfer', 'Cash'], default: null },
    processedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.model('AdvisingScheduleDraft', advisingScheduleDraftSchema);
