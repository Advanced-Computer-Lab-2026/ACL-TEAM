const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const ROLES = require('../constants/roles');
const { MIN_GPA, MAX_GPA, validGpa, isStudentRole, classifyGpa } = require('../constants/grading');
const { ADVISING_REASONS } = require('../constants/advising');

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
    gpa: { type: Number, min: MIN_GPA, max: MAX_GPA },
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
    advisingReason: { type: String, enum: ADVISING_REASONS },
    transferOrigin: { type: String, trim: true, default: '' },
    scheduleStatus: String,
    pendingRequestType: String,
    consecutiveProbationSemesters: { type: Number, default: 0 },
    probationWarningLastSentCycle: { type: String, default: null },
    probationWarningSentAt: { type: Date, default: null },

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

userSchema.pre('validate', function () {
  if (isStudentRole(this.role) && validGpa(this.gpa)) {
    Object.assign(this, classifyGpa(this.gpa, this.advisingReason));
  }
});

// Keep query-based GPA updates consistent with document saves. Unrelated account
// updates (password resets, activation, advisor assignments) do not touch GPA.
userSchema.pre(['updateOne', 'findOneAndUpdate'], async function () {
  const update = this.getUpdate() || {};
  if (Array.isArray(update)) throw new Error('Use a document save for User pipeline updates');
  for (const operator of ['$inc', '$mul', '$min', '$max', '$rename']) {
    if (Object.keys(update[operator] || {}).some((key) => ['gpa', 'role', 'academicStanding'].includes(key))) {
      throw new Error('Set GPA explicitly so student classification can be updated');
    }
  }
  let values = { ...update.$setOnInsert, ...update, ...update.$set };
  if (!['gpa', 'role', 'academicStanding', 'advisingReason'].some((key) => Object.hasOwn(values, key))) return;
  const current = await this.model.findOne(this.getFilter()).select('role gpa advisingReason').session(this.getOptions().session || null).lean();
  if (current) values = { ...update, ...update.$set };
  const role = values.role ?? current?.role;
  const gpa = Object.hasOwn(values, 'gpa') ? (values.gpa == null ? null : Number(values.gpa)) : current?.gpa;
  if (gpa != null && !validGpa(gpa)) throw new RangeError('GPA must be between 0.7 and 5.0');
  const advisingReason = Object.hasOwn(values, 'advisingReason') ? values.advisingReason : current?.advisingReason;
  if (isStudentRole(role) && validGpa(gpa)) {
    update.$set = { ...update.$set, ...classifyGpa(gpa, advisingReason) };
    if (current && current.role !== update.$set.role) {
      update.$inc = { ...update.$inc, tokenVersion: (update.$inc?.tokenVersion || 0) + 1 };
    }
    for (const key of ['role', 'academicStanding']) {
      delete update[key];
      if (update.$setOnInsert) delete update.$setOnInsert[key];
    }
    this.setUpdate(update);
  }
  this.setOptions({ runValidators: true });
});

userSchema.pre('updateMany', function () {
  const update = this.getUpdate() || {};
  if (Array.isArray(update) || Object.entries(update).some(([key, value]) =>
    ['gpa', 'role', 'academicStanding'].includes(key)
    || (key.startsWith('$') && Object.keys(value || {}).some((field) => ['gpa', 'role', 'academicStanding'].includes(field))))) {
    throw new Error('Update student GPAs individually to preserve role classification');
  }
});

userSchema.pre('save', async function (next) {
  if (!this.isNew && this.isModified('role') && isStudentRole(this.role)) {
    this.$inc('tokenVersion', 1);
  }
  if (!this.isModified('password')) return next();
  this.password = await bcrypt.hash(this.password, 10);
  next();
});

userSchema.methods.comparePassword = function (plain) {
  return bcrypt.compare(plain, this.password);
};

module.exports = mongoose.model('User', userSchema);
