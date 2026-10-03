const mongoose = require('mongoose');

// Req 11, 12: which Advisor accounts are part of the advising system.
// Kept apart from User so adding or removing an advisor never touches the advisor's
// account, their assigned students or anything they did before (schedule activity history).
// One record per advisor; removing flips inAdvisingSystem off instead of deleting the record.
const advisingSystemAdvisorSchema = new mongoose.Schema(
  {
    advisor: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    inAdvisingSystem: { type: Boolean, default: true },
    addedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    addedAt: Date,
    removedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
    removedAt: Date,
  },
  { timestamps: true }
);

module.exports = mongoose.model('AdvisingSystemAdvisor', advisingSystemAdvisorSchema);
