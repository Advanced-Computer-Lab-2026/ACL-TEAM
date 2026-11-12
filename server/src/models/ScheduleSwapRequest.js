const mongoose = require('mongoose');

// Reqs 35–39: one persistent request, completed by another eligible student.
const schema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term', required: true },
  sourceGroup: { type: mongoose.Schema.Types.ObjectId, ref: 'StandardScheduleGroup', required: true },
  sourceGroupName: { type: String, required: true },
  desiredGroups: [{ type: mongoose.Schema.Types.ObjectId, ref: 'StandardScheduleGroup' }],
  courseCodes: [String],
  scheduleSnapshot: { type: Array, required: true },
  status: { type: String, enum: ['Open', 'Completed', 'Withdrawn', 'Expired'], default: 'Open' },
  deadline: { type: Date, required: true },
  completedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  destinationGroupName: String,
  completedAt: Date,
  withdrawnAt: Date,
}, { timestamps: true });
schema.index({ student: 1 }, { unique: true, partialFilterExpression: { status: 'Open' } });
schema.index({ term: 1, status: 1, desiredGroups: 1 });
module.exports = mongoose.model('ScheduleSwapRequest', schema);
