const mongoose = require('mongoose');
const Draft = require('../models/AdvisingScheduleDraft');

// A processing action creates the next version. Reopening refers to the version
// being revised. Legacy processed drafts start at version 1.
module.exports = async function recordScheduleLifecycle(req, student, action, reason, options = {}) {
  const reopened = action === 'reopened';
  const previous = { $max: [
    { $ifNull: ['$scheduleVersion', 0] },
    { $cond: [{ $in: ['$status', ['Processed', 'Reopened']] }, 1, 0] },
  ] };
  const version = reopened ? { $max: [previous, 1] } : { $add: [previous, 1] };
  const now = new Date();
  const snapshot = {
    _id: new mongoose.Types.ObjectId(), action,
    studentId: student.studentId || '', studentName: student.fullName,
    staff: { id: req.user._id, fullName: req.user.fullName, email: req.user.email, role: req.user.role },
    occurredAt: now, reason: reopened ? reason : '',
  };
  return Draft.findOneAndUpdate({ student: student._id, ...options.filter }, [{ $set: {
    student: { $literal: student._id },
    advisor: { $literal: student.advisor || req.user._id },
    status: reopened ? 'Draft' : 'Processed',
    blockingStep: reopened ? 'Advisor must revise the reopened schedule' : null,
    processedAt: reopened ? null : now,
    ...(reopened ? { reviewRequiredAfterReopen: true, reopenedAt: now, reopeningReason: { $literal: reason } } : {}),
    ...(options.processedSchedule ? { processedSchedule: { $literal: options.processedSchedule } } : {}),
    createdAt: { $ifNull: ['$createdAt', now] },
    scheduleVersion: version,
    lifecycleHistory: { $concatArrays: [
      { $ifNull: ['$lifecycleHistory', []] },
      [{ $mergeObjects: [{ $literal: snapshot }, { scheduleVersion: version }] }],
    ] },
  } }], { upsert: options.session ? false : true, new: true, ...(options.session ? { session: options.session } : {}) });
};
