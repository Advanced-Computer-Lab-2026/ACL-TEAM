const User = require('../models/User');
const Draft = require('../models/AdvisingScheduleDraft');
const Term = require('../models/Term');
const Offering = require('../models/CourseOffering');
const Registration = require('../models/CourseRegistration');
const Request = require('../models/SlotChangeRequest');
const ROLES = require('../constants/roles');
const { notifyAdvisorSlotChangeSubmitted, notifyAdvisorSlotChangeWithdrawn, notifySlotChangeDecision } = require('../services/notificationService');
const { demand, id, validId, beforeDeadline, overlaps, publicSlot, handleError, transaction, notifyAfterCommit } = require('../utils/requestScheduleRules');

// Reqs 40–48 operate on the completed advising draft, never an unrelated current-term schedule.
async function context(studentId, session = null) {
  const student = await User.findById(studentId).session(session).lean();
  demand(student?.role === ROLES.ADVISING_STUDENT, 'Advising student not found', 404);
  const draft = await Draft.findOne({ student: studentId }).session(session);
  demand(draft?.term, 'There is no completed advising schedule to review');
  const term = await Term.findById(draft.term).session(session);
  demand(term, 'The advising term no longer exists');
  const offerings = await Offering.find({ term: term._id, course: { $in: draft.courses.map((c) => c.course) } }).session(session);
  const registrations = await Registration.find({ student: studentId, term: term._id, status: 'registered' }).session(session);
  const courses = draft.courses.map((course) => {
    const offering = offerings.find((o) => id(o.course) === id(course.course));
    const registration = registrations.find((r) => id(r.offering) === id(offering));
    // Older slot-assignment writers stored the ready schedule in registrations.
    const assigned = course.assignedSlots?.length ? course.assignedSlots : registration?.assignedSlots || [];
    return { course, offering, registration, assigned: assigned.map(id) };
  });
  const complete = courses.length > 0 && courses.every((c) => c.offering?.published && c.assigned.length > 0
    && c.assigned.every((s) => c.offering.slots.id(s))
    && ['Lecture', 'Tutorial', 'Lab'].every((type) => !c.offering.slots.some((s) => s.type === type)
      || c.assigned.some((s) => c.offering.slots.id(s).type === type)));
  return { student, draft, term, courses, complete };
}
function reviewable(ctx) {
  demand(ctx.draft.status === 'Ready for Student Review' && !ctx.draft.processedAt, 'The schedule must be Ready for Student Review and not processed');
  demand(beforeDeadline(ctx.term.advisingDeadline), 'The advising deadline has passed', 403);
  demand(ctx.complete, 'The completed schedule must have assigned lecture, tutorial and lab slots for every course');
}
async function scopedRequest(req, session = null) {
  demand(validId(req.params.requestId), 'Invalid slot-change request', 400);
  const row = await Request.findById(req.params.requestId).session(session);
  demand(row, 'Slot-change request not found', 404);
  const student = await User.findById(row.student).session(session).lean();
  demand(student?.role === ROLES.ADVISING_STUDENT, 'Student not found', 404);
  if (req.user.role === ROLES.ADVISING_STUDENT) demand(id(row.student) === id(req.user), 'Request not found', 404);
  else if (req.user.role === ROLES.ADVISOR) demand(id(student.advisor) === id(req.user), 'Request not found', 404);
  else demand(req.user.role === ROLES.COORDINATOR, 'You cannot review slot-change requests', 403);
  return { row, student };
}
function alternatives(ctx, row) {
  const entry = ctx.courses.find((c) => c.course.courseCode === row.courseCode && id(c.offering) === id(row.offering));
  demand(entry && entry.assigned.includes(id(row.currentSlot)), 'The requested current slot is no longer assigned');
  const others = ctx.courses.flatMap((c) => c.assigned.filter((s) => s !== id(row.currentSlot)).map((s) => ({ code: c.course.courseCode, slot: c.offering.slots.id(s) })));
  return entry.offering.slots.filter((s) => s.type === row.slotType && id(s) !== id(row.currentSlot)).map((s) => {
    const clashes = others.filter((x) => overlaps(s, x.slot)).map((x) => `${x.code}: ${x.slot.day} ${x.slot.startTime}–${x.slot.endTime}`);
    const remainingSeats = s.maxCapacity - s.assignedCount;
    return { ...publicSlot(s), remainingSeats, clashes, available: remainingSeats > 0 && !clashes.length };
  });
}
// The same-type groups a student may ask for instead of one assigned slot: seats left and no clash.
const openChoices = (ctx, c, slot) => alternatives(ctx, { courseCode: c.course.courseCode, offering: c.offering._id, currentSlot: slot._id, slotType: slot.type })
  .filter((s) => s.available).map(({ clashes, available, ...s }) => s);
exports.context = async (req, res) => {
  try {
    const ctx = await context(req.user._id);
    let unavailableReason = '';
    try { reviewable(ctx); } catch (error) { unavailableReason = error.message; }
    const pending = new Set((await Request.find({ student: req.user._id, draft: ctx.draft._id, status: 'Pending' }).select('currentSlot').lean()).map((r) => id(r.currentSlot)));
    return res.json({ status: ctx.draft.status, deadline: ctx.term.advisingDeadline, canRequest: !unavailableReason, unavailableReason,
      courses: ctx.draft.status !== 'Ready for Student Review' || ctx.draft.processedAt ? [] : ctx.courses.map((c) => ({ code: c.course.courseCode, name: c.course.courseName,
        slots: c.assigned.map((s) => c.offering?.slots.id(s)).filter(Boolean).map((slot) => ({ ...publicSlot(slot), pendingRequest: pending.has(id(slot)),
          options: unavailableReason ? [] : openChoices(ctx, c, slot) })) })) });
  } catch (error) {
    if (error.status === 409) return res.json({ canRequest: false, unavailableReason: error.message, courses: [] });
    return handleError(res, error);
  }
};
exports.list = async (req, res) => {
  try {
    const filter = {};
    if (req.user.role === ROLES.ADVISING_STUDENT) filter.student = req.user._id;
    else if (req.user.role === ROLES.ADVISOR) filter.student = { $in: (await User.find({ advisor: req.user._id, role: ROLES.ADVISING_STUDENT }).select('_id').lean()).map((s) => s._id) };
    else demand(req.user.role === ROLES.COORDINATOR, 'You cannot view slot-change requests', 403);
    if (req.query.status) {
      demand(['Pending', 'Approved', 'Rejected', 'Withdrawn'].includes(req.query.status), 'Invalid status filter', 400);
      filter.status = req.query.status;
    }
    if (req.query.course) filter.courseCode = String(req.query.course).trim().toUpperCase();
    const from = req.query.from ? new Date(`${req.query.from}T00:00:00.000Z`) : null;
    const to = req.query.to ? new Date(`${req.query.to}T23:59:59.999Z`) : null;
    demand((!from || !Number.isNaN(+from)) && (!to || !Number.isNaN(+to)) && (!from || !to || from <= to), 'Invalid submission date range', 400);
    if (from || to) filter.submittedAt = { ...(from ? { $gte: from } : {}), ...(to ? { $lte: to } : {}) };
    let rows = await Request.find(filter).populate('student', 'fullName studentId advisor').populate('advisor', 'fullName').sort({ submittedAt: -1 }).lean();
    // Current assignment determines advisor scope, even after a student is reassigned.
    const advisorIds = rows.map((r) => r.student?.advisor).filter(Boolean);
    const advisors = await User.find({ _id: { $in: advisorIds } }).select('fullName').lean();
    rows = rows.filter((r) => r.student).map((r) => ({ ...r, advisor: advisors.find((a) => id(a) === id(r.student.advisor)) || null }));
    if (req.query.advisor) rows = rows.filter((r) => id(r.advisor) === req.query.advisor);
    if (req.query.studentId) rows = rows.filter((r) => id(r.student) === req.query.studentId || r.student.studentId === req.query.studentId);
    const search = String(req.query.search || '').trim().toLowerCase();
    if (search) rows = rows.filter((r) => [r.student.fullName, r.student.studentId, r.courseCode].some((s) => String(s || '').toLowerCase().includes(search)));
    return res.json({ requests: rows, advisors: advisors.map((a) => ({ id: a._id, name: a.fullName })) });
  } catch (error) { return handleError(res, error); }
};
exports.submit = async (req, res) => {
  try {
    demand(validId(req.body.currentSlotId) && typeof req.body.courseCode === 'string', 'Choose an assigned course slot', 400);
    demand(req.body.preferenceNote === undefined || typeof req.body.preferenceNote === 'string', 'Preference note must be text', 400);
    const reason = (req.body.preferenceNote || '').trim();
    demand(reason.length <= 1000, 'Preference note may contain at most 1000 characters', 400);
    const result = await transaction(async (session) => {
      const ctx = await context(req.user._id, session); reviewable(ctx);
      demand(ctx.student.advisor, 'An assigned advisor is required');
      const entry = ctx.courses.find((c) => c.course.courseCode === req.body.courseCode && c.assigned.includes(req.body.currentSlotId));
      demand(entry, 'Select one of your currently assigned slots', 400);
      const slot = entry.offering.slots.id(req.body.currentSlotId);
      demand(!await Request.exists({ student: req.user._id, draft: ctx.draft._id, currentSlot: slot._id, status: 'Pending' }).session(session), 'A pending request already exists for this slot');
      let requested = null;
      if (req.body.requestedSlotId !== undefined) {
        demand(validId(req.body.requestedSlotId), 'Choose the session you want instead', 400);
        demand(openChoices(ctx, entry, slot).some((s) => s.id === req.body.requestedSlotId), 'That session is full, clashes with your schedule, or is not another group of this session', 400);
        requested = entry.offering.slots.id(req.body.requestedSlotId);
      }
      // Lock the draft against concurrent processing, editing or another submission.
      ctx.draft.increment();
      ctx.draft.markModified('updatedAt'); await ctx.draft.save({ session });
      const [row] = await Request.create([{ student: req.user._id, advisor: ctx.student.advisor, draft: ctx.draft._id, term: ctx.term._id,
        offering: entry.offering._id, currentSlot: slot._id, currentSlotSnapshot: publicSlot(slot), courseCode: entry.course.courseCode,
        slotType: slot.type, fromGroupNumber: slot.groupNumber, reason,
        ...(requested ? { requestedSlot: requested._id, requestedSlotSnapshot: publicSlot(requested) } : {}) }], { session });
      return { row, student: ctx.student, requested };
    });
    // The advisor's notification names the requested group; toGroupNumber stays empty until approval.
    await notifyAfterCommit(() => notifyAdvisorSlotChangeSubmitted(result.student,
      result.requested ? { ...result.row.toObject(), toGroupNumber: result.requested.groupNumber } : result.row));
    return res.status(201).json({ message: 'Slot-change request submitted.', request: result.row });
  } catch (error) { return handleError(res, error); }
};
exports.detail = async (req, res) => {
  try {
    const { row, student } = await scopedRequest(req);
    const staff = req.user.role !== ROLES.ADVISING_STUDENT;
    let choices = [], unavailableReason = '';
    if (row.status === 'Pending' && staff) {
      try {
        const ctx = await context(student._id); reviewable(ctx);
        demand(id(ctx.draft) === id(row.draft) && id(ctx.term) === id(row.term), 'This request belongs to an older schedule');
        choices = alternatives(ctx, row).filter((s) => !row.requestedSlot || s.id === id(row.requestedSlot));
      } catch (error) { if (!error.status) throw error; unavailableReason = error.message; }
    }
    return res.json({ request: row, student: { fullName: student.fullName, studentId: student.studentId }, alternatives: choices, unavailableReason });
  } catch (error) { return handleError(res, error); }
};
exports.withdraw = async (req, res) => {
  try {
    const { row, student } = await scopedRequest(req);
    demand(req.user.role === ROLES.ADVISING_STUDENT, 'Only students can withdraw their requests', 403);
    const updated = await Request.findOneAndUpdate({ _id: row._id, student: req.user._id, status: 'Pending' }, { $set: { status: 'Withdrawn', withdrawnAt: new Date() } }, { new: true });
    demand(updated, 'Only a pending request can be withdrawn');
    await notifyAfterCommit(() => notifyAdvisorSlotChangeWithdrawn(student, { ...updated.toObject(), advisor: student.advisor }));
    return res.json({ message: 'Slot-change request withdrawn.' });
  } catch (error) { return handleError(res, error); }
};
exports.decide = async (req, res) => {
  try {
    const { decision, replacementSlotId } = req.body;
    demand(['Approved', 'Rejected'].includes(decision), 'Choose Approved or Rejected', 400);
    demand(req.body.responseNote === undefined || typeof req.body.responseNote === 'string', 'Response note must be text', 400);
    const note = (req.body.responseNote || '').trim();
    demand(note.length <= 1000, 'Response note may contain at most 1000 characters', 400);
    const result = await transaction(async (session) => {
      const { row, student } = await scopedRequest(req, session);
      demand([ROLES.ADVISOR, ROLES.COORDINATOR].includes(req.user.role), 'Only staff may decide requests', 403);
      demand(row.status === 'Pending', 'This request is no longer pending');
      if (decision === 'Approved') {
        demand(validId(replacementSlotId), 'Select an exact replacement slot', 400);
        demand(!row.requestedSlot || id(row.requestedSlot) === replacementSlotId, 'Approve the session the student requested, or reject the request', 400);
        const ctx = await context(student._id, session); reviewable(ctx);
        demand(id(ctx.draft) === id(row.draft) && id(ctx.term) === id(row.term), 'This request belongs to an older schedule');
        const choice = alternatives(ctx, row).find((s) => s.id === replacementSlotId);
        demand(choice?.available, 'The replacement slot is full, clashes, or is no longer available');
        const entry = ctx.courses.find((c) => id(c.offering) === id(row.offering));
        const oldSlot = entry.offering.slots.id(row.currentSlot);
        const newSlot = entry.offering.slots.id(replacementSlotId);
        demand(oldSlot.assignedCount > 0, 'The current slot occupancy is inconsistent; ask the coordinator to reconcile it');
        oldSlot.assignedCount -= 1; newSlot.assignedCount += 1;
        // Shared offering writes serialize approvals competing for the final seat.
        await entry.offering.save({ session });
        entry.course.assignedSlots = entry.assigned.map((s) => s === id(row.currentSlot) ? replacementSlotId : s);
        await ctx.draft.save({ session });
        if (entry.registration?.assignedSlots.some((s) => id(s) === id(row.currentSlot))) {
          entry.registration.assignedSlots = entry.course.assignedSlots;
          await entry.registration.save({ session });
        }
        row.replacementSlot = replacementSlotId; row.replacementSlotSnapshot = publicSlot(newSlot); row.toGroupNumber = newSlot.groupNumber;
      }
      row.status = decision; row.responseNote = note; row.reviewedBy = req.user._id; row.reviewedAt = new Date();
      await row.save({ session });
      return { row, student };
    });
    await notifyAfterCommit(() => notifySlotChangeDecision(result.student, { ...result.row.toObject(), decision, note }));
    return res.json({ message: `Slot-change request ${decision.toLowerCase()}.`, request: result.row });
  } catch (error) { return handleError(res, error); }
};
