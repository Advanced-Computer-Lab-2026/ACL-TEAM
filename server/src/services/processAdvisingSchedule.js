const Draft = require('../models/AdvisingScheduleDraft');
const User = require('../models/User');
const Registration = require('../models/CourseRegistration');
const Offering = require('../models/CourseOffering');
const Action = require('../models/WorkflowAction');
const lifecycle = require('./scheduleLifecycleService');
const rules = require('../utils/scheduleProcessingRules');
const { transaction, demand, publicSlot } = require('../utils/requestScheduleRules');

module.exports = async function processSchedule(req, studentId) {
  return transaction(async (session) => {
    const student = await User.findById(studentId).session(session).lean();
    demand(student?.role === 'Advising Student', 'Advising student not found', 404);
    demand(req.user.role === 'Coordinator' || (req.user.role === 'Advisor' && String(student.advisor) === String(req.user._id)), 'Advising student not found', 404);
    const draft = await Draft.findOne({ student: studentId }).session(session).lean();
    demand(draft, 'Open and complete an advising draft before processing.');
    const context = await require('../controllers/draftScheduleController').buildContext(student, draft, undefined, session);
    const processing = rules(draft, context);
    if (!processing.canProcess) {
      const error = new Error('Resolve all processing issues before finalizing the schedule.');
      error.status = 409; error.processing = processing; throw error;
    }
    // Serialize with slot submissions/approvals, draft edits and other processing calls.
    const courses = draft.courses.map((entry) => {
      const offering = context.offeringByCourse.get(String(entry.course));
      const schedule = { lecture: [], tutorial: [], lab: [] };
      for (const slot of offering.slots.filter((s) => entry.assignedSlots.map(String).includes(String(s._id)))) {
        schedule[slot.type.toLowerCase()].push(publicSlot(slot));
      }
      return { offeringId: offering._id, code: entry.courseCode, name: entry.courseName, schedule };
    });
    const processedSchedule = { term: { id: context.term._id, name: context.term.name, academicYear: context.term.academicYear }, courses };
    const saved = await lifecycle(req, student, 'processed', '', { session,
      filter: { _id: draft._id, status: draft.status, updatedAt: draft.updatedAt, processedAt: null }, processedSchedule });
    demand(saved, 'The schedule changed while processing. Refresh and try again.');
    // Touch the offerings to conflict with concurrent capacity/publication edits; do not reserve seats twice.
    for (const entry of draft.courses) {
      const offering = context.offeringByCourse.get(String(entry.course));
      await Offering.updateOne({ _id: offering._id }, { $inc: { __v: 1 } }, { session });
      const existing = await Registration.findOne({ student: studentId, offering: offering._id }).session(session).lean();
      demand(!existing?.academicResult, `Cannot overwrite a graded registration for ${entry.courseCode}.`);
      await Registration.updateOne({ student: studentId, offering: offering._id }, { $set: {
        term: draft.term, assignedSlots: entry.assignedSlots, status: 'registered', standardScheduleGroup: null,
      } }, { upsert: true, runValidators: true, session });
    }
    // Do not silently discard unrelated registrations or their seat reservations.
    const selected = courses.map((c) => String(c.offeringId));
    const extras = context.registrations.filter((r) => String(r.term?._id) === String(draft.term)
      && r.status === 'registered' && !r.academicResult && !selected.includes(String(r.offering?._id)));
    demand(!extras.length, 'Reconcile registered courses that are not in this draft before processing.');
    await User.updateOne({ _id: studentId }, { $set: { scheduleStatus: 'Processed' } }, { session });
    await Action.create([{ student: studentId, actor: req.user._id, kind: 'processing', state: 'processed', term: draft.term, scheduleHistoryRecorded: true }], { session });
    return { student, draft: saved };
  });
};
