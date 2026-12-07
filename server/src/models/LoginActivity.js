const mongoose = require('mongoose');

// Audit log of every login attempt (successful and unsuccessful) for Administrators.
// Passwords and tokens are never stored.
const loginActivitySchema = new mongoose.Schema(
  {
    email: { type: String, required: true, trim: true, lowercase: true, index: true },
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
    role: { type: String, default: null },
    success: { type: Boolean, required: true, index: true },
    reason: { type: String, trim: true, default: '' },
    ipAddress: { type: String, trim: true, default: '' },
    userAgent: { type: String, trim: true, default: '' },
  },
  { timestamps: true }
);

loginActivitySchema.index({ createdAt: -1 });

module.exports = mongoose.model('LoginActivity', loginActivitySchema);
