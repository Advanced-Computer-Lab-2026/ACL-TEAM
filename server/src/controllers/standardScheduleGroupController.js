const mongoose = require('mongoose');
const StandardScheduleGroup = require('../models/StandardScheduleGroup');
const User = require('../models/User');
const CourseOffering = require('../models/CourseOffering');
const CourseRegistration = require('../models/CourseRegistration');
const ROLES = require('../constants/roles');
const notify = require('../utils/notify');

const idIsValid = (id) => mongoose.isValidObjectId(id);

const listFields = 'name major semester term published courses';

// GET /api/standard-schedule-groups
// Coordinators use this to choose a published schedule group for a normal student.
exports.listPublished = async (req, res) => {
  try {
    const query = { published: true };
    if (req.query.term && idIsValid(req.query.term)) query.term = req.query.term;
    else if (req.query.term) return res.status(400).json({ message: 'Invalid academic term' });
    if (req.query.major && ['CS', 'DMET'].includes(req.query.major)) query.major = req.query.major;
    else if (req.query.major) return res.status(400).json({ message: 'Invalid major' });
    if (req.query.semester && Number.isInteger(Number(req.query.semester))) query.semester = Number(req.query.semester);
    else if (req.query.semester) return res.status(400).json({ message: 'Invalid semester' });

    const groups = await StandardScheduleGroup.find(query)
      .select(listFields)
      .populate('term', 'name academicYear')
      .sort({ name: 1 })
      .lean();
    return res.json({ groups });
  } catch (err) {
    console.error('Could not load standard schedule groups:', err.message);
    return res.status(500).json({ message: 'Could not load standard schedule groups' });
  }
};

function templateAssignments(group, offerings) {
  const assignments = [];
  const errors = [];
  const seenOfferings = new Set();
  const offeringById = new Map(offerings.map((offering) => [String(offering._id), offering]));

  for (const item of group.courses || []) {
    const offering = offeringById.get(String(item.offering));
    if (!offering || !offering.published || String(offering.term) !== String(group.term._id || group.term)) {
      errors.push('The template contains an unavailable course offering');
      continue;
    }
    if (seenOfferings.has(String(offering._id))) {
      errors.push('The template contains the same course offering more than once');
      continue;
    }
    seenOfferings.add(String(offering._id));
    const selected = [...new Set((item.slotIds || []).map(String))];
    if (!selected.length || selected.some((slotId) => !offering.slots.id(slotId))) {
      errors.push('The template contains an unavailable lecture, tutorial or lab slot');
      continue;
    }
    assignments.push({ offering: offering._id, slotIds: selected });
  }
  return { assignments, errors: [...new Set(errors)] };
}

function capacityChanges(registrations, assignments) {
  const deltas = new Map();
  const add = (offering, slotId, delta) => {
    const key = `${offering}:${slotId}`;
    deltas.set(key, (deltas.get(key) || 0) + delta);
  };
  for (const registration of registrations) {
    for (const slotId of registration.assignedSlots || []) add(registration.offering, slotId, -1);
  }
  for (const assignment of assignments) {
    for (const slotId of assignment.slotIds) add(assignment.offering, slotId, 1);
  }
  return deltas;
}

// PUT /api/standard-schedule-groups/:groupId/students/:studentId
// Replaces a normal student's processed schedule for the template's term.
exports.assignStudent = async (req, res) => {
  const { groupId, studentId } = req.params;
  if (!idIsValid(groupId) || !idIsValid(studentId)) return res.status(400).json({ message: 'Invalid schedule group or student' });

  try {
    const [group, student] = await Promise.all([
      StandardScheduleGroup.findById(groupId).populate('term', 'name academicYear'),
      User.findById(studentId),
    ]);
    if (!group) return res.status(404).json({ message: 'Standard schedule group not found' });
    if (!student || student.role !== ROLES.NORMAL_STUDENT) return res.status(404).json({ message: 'Normal student not found' });
    if (!group.published) return res.status(409).json({ message: 'Only a published standard schedule group can be assigned' });
    if (student.major !== group.major || student.currentSemester !== group.semester) {
      return res.status(409).json({ message: 'This student does not match the group major and semester' });
    }

    const offeringIds = group.courses.map((course) => course.offering);
    const [offerings, existing] = await Promise.all([
      CourseOffering.find({ _id: { $in: offeringIds } }),
      CourseRegistration.find({ student: student._id, term: group.term._id || group.term }),
    ]);
    const { assignments, errors } = templateAssignments(group, offerings);
    if (errors.length) return res.status(409).json({ message: 'The published template can no longer be applied', errors });

    const allOfferingIds = [...new Set([...offerings.map((o) => String(o._id)), ...existing.map((r) => String(r.offering))])];
    const allOfferings = allOfferingIds.length === offerings.length
      ? offerings
      : await CourseOffering.find({ _id: { $in: allOfferingIds } });
    const byOffering = new Map(allOfferings.map((offering) => [String(offering._id), offering]));
    const changes = capacityChanges(existing, assignments);
    for (const [key, delta] of changes) {
      const [offeringId, slotId] = key.split(':');
      const slot = byOffering.get(offeringId)?.slots.id(slotId);
      if (!slot || slot.assignedCount + delta < 0 || slot.assignedCount + delta > slot.maxCapacity) {
        return res.status(409).json({ message: 'This assignment would exceed a schedule-slot capacity. Reload and choose another group.' });
      }
    }

    // Update counters and registrations together in this request. Capacity is checked again
    // immediately before saving, so a coordinator never knowingly commits an over-capacity slot.
    for (const [key, delta] of changes) {
      if (!delta) continue;
      const [offeringId, slotId] = key.split(':');
      const offering = byOffering.get(offeringId);
      const slot = offering.slots.id(slotId);
      slot.assignedCount += delta;
      await offering.save();
    }
    await CourseRegistration.deleteMany({ student: student._id, term: group.term._id || group.term });
    await CourseRegistration.insertMany(assignments.map((assignment) => ({
      student: student._id,
      offering: assignment.offering,
      term: group.term._id || group.term,
      assignedSlots: assignment.slotIds,
      standardScheduleGroup: group._id,
      status: 'registered',
    })));
    student.standardScheduleGroup = group._id;
    student.studyGroup = group.name;
    student.scheduleStatus = 'Processed';
    // Req 6 - the workflow status is derived from this completed action.
    student.workflowStatus = 'Schedule Assigned';
    student.blockingStep = undefined;
    await student.save();
    await notify([{
      user: student._id,
      message: `The coordinator assigned you to the standard schedule ${group.name}. Your schedule was updated.`,
      type: 'success',
    }]);

    return res.json({
      message: `Assigned ${student.fullName} to ${group.name}`,
      student: { id: student._id, standardScheduleGroup: group._id, studyGroup: group.name, scheduleStatus: student.scheduleStatus, workflowStatus: student.workflowStatus },
    });
  } catch (err) {
    console.error('Could not assign standard schedule group:', err.message);
    return res.status(500).json({ message: 'Could not assign the standard schedule group' });
  }
};

exports.ping = (req, res) => res.json({ module: 'standard-schedule-groups' });
