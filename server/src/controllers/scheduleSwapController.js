const StandardScheduleGroup = require('../models/StandardScheduleGroup');
const Term = require('../models/Term');
const User = require('../models/User');
const ROLES = require('../constants/roles');
const recordWorkflowAction = require('../utils/recordWorkflowAction');
const { notifyScheduleSwap } = require('../services/notificationService');

const SLOT_KEYS = { Lecture: 'lecture', Tutorial: 'tutorial', Lab: 'lab' };

async function currentTerm() {
  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  return Term.findOne({ termStart: { $lte: now }, $or: [{ termEnd: { $gte: now } }, { termEnd: today }] })
    .sort({ termStart: -1 });
}

function buildCandidate(group) {
  const courses = [];
  for (const item of group.courses || []) {
    const offering = item.offering;
    if (!offering?.published || !offering.course) return null;
    const selectedIds = new Set((item.slotIds || []).map(String));
    const schedule = { lecture: [], tutorial: [], lab: [] };
    for (const slot of offering.slots || []) {
      if (!selectedIds.has(String(slot._id)) || !SLOT_KEYS[slot.type]) continue;
      // A destination is eligible only if every requested slot remains available.
      if (slot.assignedCount >= slot.maxCapacity) return null;
      schedule[SLOT_KEYS[slot.type]].push({
        groupNumber: slot.groupNumber,
        day: slot.day,
        startTime: slot.startTime,
        endTime: slot.endTime,
        room: slot.room,
      });
    }
    if (!selectedIds.size || Object.values(schedule).every((slots) => slots.length === 0)) return null;
    for (const slots of Object.values(schedule)) slots.sort((a, b) => a.day.localeCompare(b.day) || a.startTime.localeCompare(b.startTime));
    courses.push({ code: offering.course.code, name: offering.course.name, schedule });
  }
  return courses.sort((left, right) => left.code.localeCompare(right.code));
}

// GET /api/schedule-swaps/eligible - Req 34.  This is deliberately view-only;
// the later request/approval requirement performs the actual schedule change.
exports.eligibleGroups = async (req, res) => {
  try {
    const term = await currentTerm();
    if (!term) return res.json({ term: null, groups: [] });
    if (!term.isBeforeDeadline('swapDeadline')) {
      return res.status(403).json({ message: 'The whole-schedule swap deadline has passed' });
    }

    const groups = await StandardScheduleGroup.find({
      term: term._id,
      major: req.user.major,
      semester: req.user.currentSemester,
      published: true,
      _id: { $ne: req.user.standardScheduleGroup || null },
    })
      .populate({ path: 'courses.offering', populate: { path: 'course', select: 'code name' } })
      .sort({ name: 1 })
      .lean();
    const eligible = groups.map((group) => {
      const courses = buildCandidate(group);
      return courses && {
        id: group._id,
        groupNumber: group.groupNumber || group.name,
        name: group.name,
        courses,
      };
    }).filter(Boolean);

    return res.json({
      term: { id: term._id, name: term.name, academicYear: term.academicYear, swapDeadline: term.swapDeadline },
      groups: eligible,
    });
  } catch (err) {
    console.error('Could not load eligible schedule-swap groups:', err.message);
    return res.status(500).json({ message: 'Could not load eligible destination schedule groups' });
  }
};

// POST /api/schedule-swaps  body: { targetGroupId, status?: 'open' | 'completed' | 'withdrawn' }
// Normal Student opens, completes, or updates a group-based schedule swap and receives an in-app notification.
exports.requestOrCompleteSwap = async (req, res) => {
  try {
    if (!req.user || req.user.role !== ROLES.NORMAL_STUDENT) {
      return res.status(403).json({ message: 'Only normal students can request or complete group-based schedule swaps' });
    }

    const term = await currentTerm();
    if (!term) return res.status(404).json({ message: 'There is no active academic term' });
    if (!term.isBeforeDeadline('swapDeadline')) {
      return res.status(403).json({ message: 'The whole-schedule swap deadline has passed' });
    }

    const targetGroupId = String(req.body?.targetGroupId || req.params?.groupId || '').trim();
    if (!targetGroupId) {
      return res.status(400).json({ message: 'Choose a destination schedule group' });
    }

    const group = await StandardScheduleGroup.findOne({
      _id: targetGroupId,
      term: term._id,
      major: req.user.major,
      semester: req.user.currentSemester,
      published: true,
    })
      .populate({ path: 'courses.offering', populate: { path: 'course', select: 'code name' } })
      .lean();

    if (!group || !buildCandidate(group)) {
      return res.status(404).json({ message: 'Destination schedule group is not eligible or not found' });
    }

    const status = String(req.body?.status || (req.params?.groupId ? 'completed' : 'open')).trim().toLowerCase();
    if (!['open', 'completed', 'withdrawn'].includes(status)) {
      return res.status(400).json({ message: 'Swap action must be open, completed or withdrawn' });
    }
    const isCompleted = status === 'completed';
    const workflowStatus = isCompleted ? 'Swap Completed' : status === 'withdrawn' ? 'Swap Withdrawn' : 'Swap Request Open';
    const blockingStep = workflowStatus === 'Swap Request Open' ? 'Waiting for a matching swap partner' : null;

    if (typeof User.updateOne === 'function') {
      await User.updateOne(
        { _id: req.user._id },
        {
          $set: {
            workflowStatus,
            blockingStep,
            ...(isCompleted ? { standardScheduleGroup: group._id, studyGroup: group.name, scheduleStatus: 'Processed' } : {}),
          },
        }
      );
    }

    await recordWorkflowAction(req, req.user, 'group_swap', status,
      { term: term._id, targetGroup: group._id, groupName: group.name });
    await notifyScheduleSwap(req.user, {
      status: isCompleted ? 'completed' : status === 'withdrawn' ? 'withdrawn' : 'open',
      groupName: group.name,
      recordStudentId: req.user._id,
    });

    return res.status(isCompleted ? 200 : 201).json({
      message: isCompleted
        ? `Schedule swap to ${group.name} completed.`
        : status === 'withdrawn'
          ? `Schedule swap request for ${group.name} withdrawn.`
          : `Schedule swap request for ${group.name} is now open.`,
      workflowStatus,
      blockingStep,
      group: { id: group._id, name: group.name, groupNumber: group.groupNumber || group.name },
    });
  } catch (err) {
    console.error('Could not process schedule swap:', err.message);
    return res.status(500).json({ message: 'Could not process the schedule swap request' });
  }
};

exports.ping = (req, res) => res.json({ module: 'schedule-swaps' });
