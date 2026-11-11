const mongoose = require('mongoose');

const hideCredentials = (_document, result) => {
  delete result.encryptedTokens;
  return result;
};

const calendarConnectionSchema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  provider: { type: String, enum: ['google'], required: true },
  encryptedTokens: { type: String, required: true, select: false },
  // Access-token expiry is metadata for refreshing later, not a record TTL.
  accessTokenExpiresAt: { type: Date, required: true },
  scopes: { type: [String], required: true },
  connectedAt: { type: Date, required: true },
  googleAccountId: { type: String, default: null },
  email: { type: String, default: null },
  calendarId: { type: String, default: null },
  requiresReconnect: { type: Boolean, default: false },
  lastSyncedAt: { type: Date, default: null },
  lastSyncedTerm: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', default: null },
  syncedEventCount: { type: Number, default: 0 },
}, {
  timestamps: true,
  toJSON: { transform: hideCredentials },
  toObject: { transform: hideCredentials },
});

calendarConnectionSchema.index({ student: 1, provider: 1 }, { unique: true });

module.exports = mongoose.model('CalendarConnection', calendarConnectionSchema);
