const User = require('../models/User');
const Term = require('../models/Term');
const Group = require('../models/StandardScheduleGroup');
const Registration = require('../models/CourseRegistration');
const Swap = require('../models/ScheduleSwapRequest');
const Action = require('../models/WorkflowAction');
const ROLES = require('../constants/roles');
const { notifyScheduleSwap } = require('../services/notificationService');
const { demand, id, validId, beforeDeadline, sameCodes, handleError, transaction, notifyAfterCommit } = require('../utils/requestScheduleRules');

async function currentTerm(session = null) {
  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  return Term.findOne({ termStart: { $lte: now }, $or: [{ termEnd: { $gte: now } }, { termEnd: today }] }).sort({ termStart: -1 }).session(session);
}
async function snapshot(student, term, session = null) {
  demand(student?.role === ROLES.NORMAL_STUDENT && student.scheduleStatus === 'Processed', 'Both students must have processed schedules');
  demand(student.standardScheduleGroup, 'A current schedule group is required');
  const group = await Group.findOne({ _id: student.standardScheduleGroup, term: term._id }).session(session).lean();
  demand(group, 'The current group does not belong to this term');
  const registrations = await Registration.find({ student: student._id, term: term._id, status: 'registered' })
    .populate({ path: 'offering', populate: { path: 'course', select: 'code name' } }).session(session).lean();
  demand(registrations.length, 'A complete registered schedule is required');
  const courses = registrations.map((r) => {
    const o = r.offering;
    demand(o?.course && id(o.term) === id(term), 'The schedule contains an unavailable offering');
    const slots = (r.assignedSlots || []).map((s) => o.slots.find((x) => id(x) === id(s)));
    demand(slots.length && slots.every(Boolean), 'Every registered course must have valid assigned slots');
    demand(['Lecture', 'Tutorial', 'Lab'].every((type) => !o.slots.some((s) => s.type === type) || slots.some((s) => s.type === type)), 'The schedule has missing component assignments');
    const schedule = { lecture: [], tutorial: [], lab: [] };
    slots.forEach((s) => schedule[s.type.toLowerCase()].push({ groupNumber: s.groupNumber, day: s.day, startTime: s.startTime, endTime: s.endTime, room: s.room }));
    return { registrationId: id(r), offeringId: id(o), code: o.course.code, name: o.course.name, assignedSlots: slots.map(id).sort(), schedule };
  }).sort((a, b) => a.code.localeCompare(b.code));
  return { group, courses, codes: courses.map((c) => c.code) };
}
const signature = (courses) => JSON.stringify(courses.map((c) => [c.code, c.offeringId, [...c.assignedSlots].sort()]).sort());
async function expire() {
  const open = await Swap.find({ status: 'Open' }).populate('term').lean();
  const expired = open.filter((r) => !r.term || !beforeDeadline(r.term.swapDeadline)).map((r) => r._id);
  if (!expired.length) return;
  await Swap.updateMany({ _id: { $in: expired }, status: 'Open' }, { $set: { status: 'Expired' } });
  const students = open.filter((r) => expired.includes(r._id)).map((r) => r.student);
  await User.updateMany({ _id: { $in: students }, workflowStatus: 'Swap Request Open' }, { $set: { workflowStatus: 'Swap Expired', blockingStep: null } });
}
// Req 34/35: a destination must teach exactly the student's registered subjects, no more and no fewer.
const groupCodes = (group) => group.courses.map((c) => c.offering?.course?.code).filter(Boolean);
const GROUP_COURSES = { path: 'courses.offering', populate: { path: 'course', select: 'code name' } };
async function evidence(student, actor, state, term, group, session) {
  await Action.create([{ student: student._id, actor, kind: 'group_swap', state, term: term._id, targetGroup: group._id, groupName: group.name }], { session });
}
// Reqs 35–39. Destination selection reserves no seats: exchanging assignments has zero net occupancy.
exports.eligibleGroups = async (req, res) => {
  try {
    const term = await currentTerm();
    if (!term) return res.json({ term: null, groups: [], current: null });
    const student = await User.findById(req.user._id);
    const current = await snapshot(student, term);
    const groups = await Group.find({ term: term._id, published: true, major: student.major, semester: student.currentSemester,
      _id: { $ne: current.group._id } }).populate(GROUP_COURSES).sort({ name: 1 }).lean();
    const matching = groups.filter((g) => sameCodes(groupCodes(g), current.codes));
    return res.json({ term, current: { groupName: current.group.name, courses: current.courses }, canSubmit: beforeDeadline(term.swapDeadline),
      groups: matching.map((g) => ({ id: g._id, name: g.name, groupNumber: g.groupNumber || g.name,
        courses: g.courses.filter((c) => c.offering?.course).map((c) => {
          const schedule = { lecture: [], tutorial: [], lab: [] };
          for (const slot of c.offering.slots) if (c.slotIds.some((s) => id(s) === id(slot))) {
            schedule[slot.type.toLowerCase()].push({ groupNumber: slot.groupNumber, day: slot.day, startTime: slot.startTime, endTime: slot.endTime, room: slot.room });
          }
          return { code: c.offering.course.code, name: c.offering.course.name, schedule };
        }) })) });
  } catch (error) { return handleError(res, error); }
};
exports.submit = async (req, res) => {
  try {
    const desired = req.body?.desiredGroupIds;
    demand(Array.isArray(desired) && desired.length > 0 && desired.length <= 50 && desired.every(validId), 'Select one or more valid destination groups', 400);
    await expire();
    const result = await transaction(async (session) => {
      const term = await currentTerm(session);
      demand(term && beforeDeadline(term.swapDeadline), 'The whole-schedule swap deadline has passed', 403);
      const student = await User.findById(req.user._id).session(session);
      const source = await snapshot(student, term, session);
      const unique = [...new Set(desired.map(String))];
      const groups = await Group.find({ _id: { $in: unique, $ne: source.group._id }, term: term._id,
        published: true, major: student.major, semester: student.currentSemester }).session(session).populate(GROUP_COURSES).lean();
      demand(groups.length === unique.length, 'Choose eligible groups other than your current group', 400);
      demand(groups.every((g) => sameCodes(groupCodes(g), source.codes)), 'Choose groups whose subjects exactly match your registered subjects', 400);
      demand(!await Swap.exists({ student: student._id, status: 'Open' }).session(session), 'You already have an open swap request');
      await User.updateOne({ _id: student._id }, { $set: { workflowStatus: 'Swap Request Open',
        blockingStep: 'Waiting for another student to complete the swap' }, $inc: { __v: 1 } }, { session });
      const [request] = await Swap.create([{ student: student._id, term: term._id, sourceGroup: source.group._id,
        sourceGroupName: source.group.name, desiredGroups: unique, courseCodes: source.codes, scheduleSnapshot: source.courses, deadline: term.swapDeadline }], { session });
      await evidence(student, req.user._id, 'open', term, source.group, session);
      return { request, student };
    });
    await notifyAfterCommit(() => notifyScheduleSwap(result.student, { status: 'open' }));
    return res.status(201).json({ message: 'Swap request opened.', request: result.request });
  } catch (error) { return handleError(res, error); }
};
exports.eligibleRequests = async (req, res) => {
  try {
    await expire();
    const term = await currentTerm();
    if (!term || !beforeDeadline(term.swapDeadline)) return res.json({ requests: [] });
    const viewer = await User.findById(req.user._id);
    const mine = await snapshot(viewer, term);
    const rows = await Swap.find({ term: term._id, status: 'Open', student: { $ne: viewer._id }, desiredGroups: mine.group._id })
      .populate('desiredGroups', 'name groupNumber').sort({ createdAt: -1 }).lean();
    const requests = [];
    for (const row of rows) {
      try {
        const source = await snapshot(await User.findById(row.student), term);
        if (id(source.group) === id(mine.group) || id(source.group) !== id(row.sourceGroup) || !sameCodes(source.codes, mine.codes)
          || signature(source.courses) !== signature(row.scheduleSnapshot)) continue;
        // Anonymous allowlist: no requester ID, identity or registration IDs.
        requests.push({ id: row._id, sourceGroupName: row.sourceGroupName, desiredGroups: row.desiredGroups.map((g) => ({ id: g._id, name: g.name })),
          courses: source.courses.map(({ code, name, schedule }) => ({ code, name, schedule })), createdAt: row.createdAt });
      } catch (error) { if (!error.status) throw error; }
    }
    return res.json({ requests });
  } catch (error) { return handleError(res, error); }
};
exports.complete = async (req, res) => {
  try {
    demand(validId(req.params.requestId), 'Invalid swap request', 400);
    const result = await transaction(async (session) => {
      const row = await Swap.findById(req.params.requestId).session(session);
      demand(row && row.status === 'Open', 'This swap request is no longer open');
      demand(id(row.student) !== id(req.user), 'You cannot complete your own request');
      const term = await Term.findById(row.term).session(session);
      demand(term && id(await currentTerm(session)) === id(term) && beforeDeadline(term.swapDeadline), 'The swap deadline has passed', 403);
      const a = await User.findById(row.student).session(session);
      const b = await User.findById(req.user._id).session(session);
      const left = await snapshot(a, term, session);
      const right = await snapshot(b, term, session);
      demand(id(left.group) === id(row.sourceGroup) && id(left.group) !== id(right.group) && row.desiredGroups.some((g) => id(g) === id(right.group)), 'The current groups no longer match this request');
      demand(sameCodes(left.codes, right.codes) && signature(left.courses) === signature(row.scheduleSnapshot), 'The registered subjects or assignments have changed');
      for (const [student, source, destination] of [[a, left, right], [b, right, left]]) {
        for (const course of source.courses) {
          const replacement = destination.courses.find((c) => c.code === course.code);
          demand(replacement.offeringId === course.offeringId, 'Course offerings do not match');
          await Registration.updateOne({ _id: course.registrationId }, { $set: { assignedSlots: replacement.assignedSlots, standardScheduleGroup: destination.group._id } }, { session });
        }
        await User.updateOne({ _id: student._id }, { $set: { standardScheduleGroup: destination.group._id, studyGroup: destination.group.name,
          workflowStatus: 'Swap Completed', blockingStep: null }, $inc: { __v: 1 } }, { session });
        await evidence(student, req.user._id, 'completed', term, destination.group, session);
      }
      // Conflicting accepts touch this same document; transaction retry rechecks status.
      row.status = 'Completed'; row.completedBy = b._id; row.completedAt = new Date(); row.destinationGroupName = right.group.name;
      await row.save({ session });
      await Swap.updateMany({ student: b._id, status: 'Open' }, { $set: { status: 'Withdrawn', withdrawnAt: new Date() } }, { session });
      return { a, b, left, right };
    });
    await notifyAfterCommit(async () => {
      await notifyScheduleSwap(result.a, { status: 'completed', groupName: result.right.group.name });
      await notifyScheduleSwap(result.b, { status: 'completed', groupName: result.left.group.name });
    });
    return res.json({ message: 'Both complete schedules were exchanged successfully.' });
  } catch (error) { return handleError(res, error); }
};
exports.history = async (req, res) => {
  try {
    await expire();
    const rows = await Swap.find({ $or: [{ student: req.user._id }, { completedBy: req.user._id }] }).populate('desiredGroups', 'name')
      .populate('term', 'name academicYear').sort({ createdAt: -1 }).lean();
    return res.json({ requests: rows.map((r) => ({ id: r._id, status: r.status, sourceGroupName: r.sourceGroupName,
      desiredGroups: r.desiredGroups.map((g) => g.name), destinationGroupName: r.destinationGroupName, term: r.term,
      createdAt: r.createdAt, completedAt: r.completedAt, canWithdraw: id(r.student) === id(req.user) && r.status === 'Open' })) });
  } catch (error) { return handleError(res, error); }
};
exports.withdraw = async (req, res) => {
  try {
    demand(validId(req.params.requestId), 'Invalid swap request', 400);
    await expire();
    const row = await Swap.findOneAndUpdate({ _id: req.params.requestId, student: req.user._id, status: 'Open' }, { $set: { status: 'Withdrawn', withdrawnAt: new Date() } }, { new: true });
    demand(row, 'Only your own open request can be withdrawn');
    await User.updateOne({ _id: req.user._id, workflowStatus: 'Swap Request Open' }, { $set: { workflowStatus: 'Swap Withdrawn', blockingStep: null } });
    await notifyAfterCommit(() => Action.create({ student: req.user._id, actor: req.user._id, kind: 'group_swap', state: 'withdrawn', term: row.term }));
    return res.json({ message: 'Swap request withdrawn.' });
  } catch (error) { return handleError(res, error); }
};
exports.ping = (req, res) => res.json({ module: 'schedule-swaps' });
