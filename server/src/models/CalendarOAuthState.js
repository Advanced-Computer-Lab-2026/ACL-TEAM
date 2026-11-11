const mongoose = require('mongoose');

// One short-lived attempt to connect a student's Google Calendar.
const calendarOAuthStateSchema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  tokenVersion: { type: Number, required: true },
  stateHash: { type: String, required: true, unique: true },
  browserHash: { type: String, required: true },
  // The callback will need the original verifier to exchange Google's code.
  // Keep it server-side and exclude it from ordinary database queries.
  codeVerifier: { type: String, required: true, select: false },
  expiresAt: { type: Date, required: true },
});

// MongoDB automatically removes expired attempts. The callback will also check
// expiresAt explicitly, because this background cleanup is not instantaneous.
calendarOAuthStateSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.model('CalendarOAuthState', calendarOAuthStateSchema);
