const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const ROLES = require('../constants/roles');

const advisorChangeSchema = new mongoose.Schema(
  {
    from: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    to: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    changedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    changedAt: { type: Date, default: Date.now },
  },
  { _id: false }
);

const userSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    password: { type: String, required: true, select: false },
    role: { type: String, enum: Object.values(ROLES), required: true },
    isActive: { type: Boolean, default: true },
    tokenVersion: { type: Number, default: 0, select: false },

    // Student-only fields
    studentId: { type: String, match: /^\d{2}-\d{5}$/ },
    faculty: String,
    major: { type: String, enum: ['CS', 'DMET'] },
    gpa: Number,
    studyGroup: String, // e.g. "7th" semester
    standardScheduleGroup: { type: mongoose.Schema.Types.ObjectId, ref: 'StandardScheduleGroup', default: null },
    currentSemester: Number,
    academicStanding: { type: String, enum: ['Probation', 'Good Academic Standing'] },
    enrollmentStatus: { type: String, enum: ['active', 'inactive'], default: 'active' },
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User' }, 
    advisorHistory: [advisorChangeSchema],
    workflowStatus: String,
    blockingStep: String,
    walletBalance: { type: Number, default: 0 },
    advisingReason: String,
    scheduleStatus: String,
    pendingRequestType: String,

    // Password reset (OTP)
    resetOtpHash: { type: String, select: false },
    resetOtpExpires: { type: Date, select: false },
    resetOtpAttempts: { type: Number, default: 0, select: false },
    resetOtpRequestedAt: { type: Date, select: false },
    resetGrantHash: { type: String, select: false },
    resetGrantExpires: { type: Date, select: false },
  },
  { timestamps: true }
);

userSchema.pre('save', async function (next) {
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 10);
  next();
});

userSchema.methods.comparePassword = function (plain) {
  return bcrypt.compare(plain, this.password);
};

module.exports = mongoose.model('User', userSchema);
