const User = require('../models/User');
const Draft = require('../models/AdvisingScheduleDraft');
const Action = require('../models/WorkflowAction');
const lifecycle = require('./scheduleLifecycleService');
const { transaction, demand } = require('../utils/requestScheduleRules');

module.exports = async function reopenSchedule(req, studentId, reason) {
  demand(typeof reason === 'string' && reason.trim().length > 0 && reason.trim().length <= 2000,
    'Provide a reopening reason (1–2000 characters).', 400);
  return transaction(async (session) => {
    const student = await User.findById(studentId).session(session).lean();
    demand(student?.role === 'Advising Student', 'Advising student not found', 404);
    demand(req.user.role === 'Coordinator' || (req.user.role === 'Advisor' && String(student.advisor) === String(req.user._id)),
      'Advising student not found', 404);
    const draft = await Draft.findOne({ student: studentId }).session(session).lean();
    demand(draft?.status === 'Processed', 'Only a processed advising schedule can be reopened.');
    const updated = await lifecycle(req, student, 'reopened', reason.trim(), { session,
      filter: { _id: draft._id, status: 'Processed', updatedAt: draft.updatedAt } });
    demand(updated, 'The schedule changed while reopening. Refresh and try again.');
    await User.updateOne({ _id: studentId }, { $set: { scheduleStatus: 'Draft' } }, { session });
    await Action.create([{ student: studentId, actor: req.user._id, kind: 'processing', state: 'reopened',
      term: draft.term, scheduleHistoryRecorded: true }], { session });
    return { student, draft: updated };
  });
};
