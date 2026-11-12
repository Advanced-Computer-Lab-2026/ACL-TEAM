const mongoose = require('mongoose');

// Evidence of completed domain actions. No public create/update/delete endpoint.
const STATES = Object.freeze({
  draft: ['Draft'],
  group_swap: ['open', 'completed', 'withdrawn'],
  review: ['Ready for Student Review', 'Approved', 'Revision Requested'],
  approval: ['Approved', 'Rejected'],
  settlement: ['Paid', 'Deferred', 'Refunded'],
  processing: ['processed', 'reopened'],
});
const schema = new mongoose.Schema({
  student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  kind: { type: String, enum: Object.keys(STATES), required: true },
  state: { type: String, required: true },
  term: { type: mongoose.Schema.Types.ObjectId, ref: 'Term' },
  targetGroup: { type: mongoose.Schema.Types.ObjectId, ref: 'StandardScheduleGroup' },
  groupName: { type: String, default: '' },
  scheduleHistoryRecorded: { type: Boolean },
}, { timestamps: true });
schema.pre('validate', function () {
  if (!STATES[this.kind]?.includes(this.state)) this.invalidate('state', 'Invalid workflow action');
});
schema.index({ student: 1, createdAt: -1 });
module.exports = mongoose.model('WorkflowAction', schema);
