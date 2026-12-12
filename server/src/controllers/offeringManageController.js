const mongoose = require('mongoose');
const CourseOffering = require('../models/CourseOffering');

// Reqs 25, 26, 27 - Member 6 (Administrator): update, delete, publish and unpublish
// course offerings and their lecture / tutorial / lab slots.
// Create and view (reqs 22, 23) live in offeringController.js.

const SLOT_FIELDS = ['type', 'groupNumber', 'day', 'startTime', 'endTime', 'room', 'maxCapacity'];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

const toMinutes = (time) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};
const overlaps = (a, b) =>
  a.day === b.day && toMinutes(a.startTime) < toMinutes(b.endTime) && toMinutes(b.startTime) < toMinutes(a.endTime);
const slotLabel = (code, s) => `${code} ${s.type} ${s.groupNumber} (${s.day} ${s.startTime}-${s.endTime}, ${s.room})`;

const findOffering = async (id) =>
  mongoose.isValidObjectId(id) ? CourseOffering.findById(id).populate('course', 'code name') : null;

// Checks one slot's values. Returns errors keyed by field name.
const validateSlot = (values, offering, slotId) => {
  const errors = {};
  if (!CourseOffering.SLOT_TYPES.includes(values.type)) errors.type = 'Choose Lecture, Tutorial or Lab';
  if (!Number.isInteger(Number(values.groupNumber)) || Number(values.groupNumber) < 1) {
    errors.groupNumber = 'Group number must be a whole number of 1 or more';
  }
  if (!CourseOffering.DAYS.includes(values.day)) errors.day = 'Choose a teaching day (Saturday to Thursday)';
  if (!TIME.test(values.startTime || '')) errors.startTime = 'Use a 24-hour time such as 08:15';
  if (!TIME.test(values.endTime || '')) errors.endTime = 'Use a 24-hour time such as 09:45';
  if (!errors.startTime && !errors.endTime && toMinutes(values.endTime) <= toMinutes(values.startTime)) {
    errors.endTime = 'End time must be after the start time';
  }
  if (!values.room || !String(values.room).trim()) errors.room = 'Room is required';

  const capacity = Number(values.maxCapacity);
  const current = offering.slots.id(slotId);
  if (!Number.isInteger(capacity) || capacity < 1) {
    errors.maxCapacity = 'Capacity must be a whole number of 1 or more';
  } else if (current && capacity < current.assignedCount) {
    errors.maxCapacity = `Capacity cannot be lower than the ${current.assignedCount} students already assigned`;
  }

  const duplicate = offering.slots.find(
    (s) => String(s._id) !== String(slotId) && s.type === values.type && s.groupNumber === Number(values.groupNumber)
  );
  if (duplicate && !errors.groupNumber) errors.groupNumber = `${values.type} group ${values.groupNumber} already exists`;
  return errors;
};

// Timetable conflicts for the given slots of an offering, against every other slot in the
// same term: two slots may not share a room at the same time, and an instructor may not
// teach two lectures at the same time (tutorials and labs are run by teaching assistants).
const findClashes = async (offering, slots, instructors) => {
  const others = await CourseOffering.find({ term: offering.term, _id: { $ne: offering._id } }).populate('course', 'code');
  const code = offering.course.code;
  const clashes = [];

  for (const slot of slots) {
    const sameOffering = offering.slots.filter((s) => String(s._id) !== String(slot._id));
    for (const other of sameOffering) {
      if (other.room === slot.room && overlaps(slot, other)) {
        clashes.push(`Room ${slot.room} is already used by ${slotLabel(code, other)}`);
      }
    }
    for (const o of others) {
      for (const other of o.slots) {
        if (!overlaps(slot, other)) continue;
        if (other.room === slot.room) {
          clashes.push(`Room ${slot.room} is already used by ${slotLabel(o.course.code, other)}`);
        }
        const shared = instructors.filter((i) => o.instructors.includes(i));
        if (slot.type === 'Lecture' && other.type === 'Lecture' && shared.length) {
          clashes.push(`${shared.join(', ')} already teaches ${slotLabel(o.course.code, other)}`);
        }
      }
    }
  }
  return [...new Set(clashes)];
};

const conflict = (res, clashes) =>
  res.status(409).json({ message: 'This change would create a timetable conflict', clashes });

// GET /api/offerings/manage/term/:termId - offerings of a term for the management screen
exports.listForManagement = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.termId)) return res.status(400).json({ message: 'Choose an academic term' });
    const offerings = await CourseOffering.find({ term: req.params.termId })
      .populate('course', 'code name')
      .sort({ createdAt: 1 });
    offerings.sort((a, b) => a.course.code.localeCompare(b.course.code));
    res.json(offerings);
  } catch (err) {
    res.status(500).json({ message: 'Could not load course offerings' });
  }
};

// PATCH /api/offerings/:id - Req 25: instructors and eligible major/semester groups
exports.updateOffering = async (req, res) => {
  try {
    const offering = await findOffering(req.params.id);
    if (!offering) return res.status(404).json({ message: 'Course offering not found' });

    const errors = {};
    const { instructors = offering.instructors, eligibleGroups = offering.eligibleGroups } = req.body;
    const cleanInstructors = Array.isArray(instructors)
      ? [...new Set(instructors.map((i) => String(i).trim()).filter(Boolean))]
      : null;
    if (!cleanInstructors) errors.instructors = 'Instructors must be a list of names';

    const groups = Array.isArray(eligibleGroups) ? eligibleGroups : null;
    if (
      !groups ||
      groups.some((g) => !['CS', 'DMET'].includes(g.major) || !Number.isInteger(Number(g.semester)) || g.semester < 1 || g.semester > 10)
    ) {
      errors.eligibleGroups = 'Each group needs a major (CS or DMET) and a semester from 1 to 10';
    }
    if (Object.keys(errors).length) return res.status(400).json({ message: 'Please fix the highlighted fields', errors });

    const lectures = offering.slots.filter((s) => s.type === 'Lecture');
    const clashes = await findClashes(offering, lectures, cleanInstructors);
    if (clashes.length) return conflict(res, clashes);

    offering.instructors = cleanInstructors;
    offering.eligibleGroups = groups.map((g) => ({ major: g.major, semester: Number(g.semester) }));
    await offering.save();
    res.json(offering);
  } catch (err) {
    res.status(500).json({ message: 'Could not update the course offering' });
  }
};

// PATCH /api/offerings/:id/slots/:slotId - Req 25: one lecture, tutorial or lab group
exports.updateSlot = async (req, res) => {
  try {
    const offering = await findOffering(req.params.id);
    const slot = offering && offering.slots.id(req.params.slotId);
    if (!slot) return res.status(404).json({ message: 'Slot not found' });

    const values = {};
    for (const f of SLOT_FIELDS) values[f] = req.body[f] !== undefined ? req.body[f] : slot[f];
    values.room = String(values.room || '').trim();
    const errors = validateSlot(values, offering, slot._id);
    if (Object.keys(errors).length) return res.status(400).json({ message: 'Please fix the highlighted fields', errors });

    values.groupNumber = Number(values.groupNumber);
    values.maxCapacity = Number(values.maxCapacity);
    const clashes = await findClashes(offering, [{ ...values, _id: slot._id }], offering.instructors);
    if (clashes.length) return conflict(res, clashes);

    // Only update while capacity still covers the assigned students, so a student assigned
    // in the meantime can never be pushed over capacity.
    const set = {};
    for (const f of SLOT_FIELDS) set[`slots.$.${f}`] = values[f];
    const result = await CourseOffering.updateOne(
      { _id: offering._id, slots: { $elemMatch: { _id: slot._id, assignedCount: { $lte: values.maxCapacity } } } },
      { $set: set }
    );
    if (!result.matchedCount) {
      return res.status(409).json({ message: 'More students were assigned meanwhile. Reload and try a higher capacity.' });
    }
    res.json(await findOffering(offering._id));
  } catch (err) {
    res.status(500).json({ message: 'Could not update the slot' });
  }
};

// POST /api/offerings/:id/slots - Term demand planner: add one lecture, tutorial or lab group
// to an existing offering, with the same checks as editing a slot (req 25).
exports.addSlot = async (req, res) => {
  try {
    const offering = await findOffering(req.params.id);
    if (!offering) return res.status(404).json({ message: 'Course offering not found' });

    const values = {};
    for (const f of SLOT_FIELDS) values[f] = req.body?.[f];
    values.room = String(values.room || '').trim();
    const errors = validateSlot(values, offering, undefined);
    if (Object.keys(errors).length) return res.status(400).json({ message: 'Please fix the highlighted fields', errors });

    values.groupNumber = Number(values.groupNumber);
    values.maxCapacity = Number(values.maxCapacity);
    const clashes = await findClashes(offering, [values], offering.instructors);
    if (clashes.length) return conflict(res, clashes);

    // Added only while no group with the same type and number exists, so two administrators
    // adding the same group at once cannot create a duplicate.
    const result = await CourseOffering.updateOne(
      { _id: offering._id, slots: { $not: { $elemMatch: { type: values.type, groupNumber: values.groupNumber } } } },
      { $push: { slots: { ...values, assignedCount: 0 } } }
    );
    if (!result.modifiedCount) {
      return res.status(409).json({ message: `${values.type} group ${values.groupNumber} already exists. Reload and choose another group number.` });
    }
    res.status(201).json(await findOffering(offering._id));
  } catch (err) {
    res.status(500).json({ message: 'Could not add the group' });
  }
};

// DELETE /api/offerings/:id - Req 26
exports.deleteOffering = async (req, res) => {
  try {
    const offering = await findOffering(req.params.id);
    if (!offering) return res.status(404).json({ message: 'Course offering not found' });

    // Deleted only if no slot has assigned students at the moment of deletion
    const result = await CourseOffering.deleteOne({
      _id: offering._id,
      slots: { $not: { $elemMatch: { assignedCount: { $gt: 0 } } } },
    });
    if (!result.deletedCount) {
      return res.status(409).json({
        message: `${offering.course.code} has students assigned to its slots. Move or remove those assignments first.`,
      });
    }
    res.json({ message: `${offering.course.code} offering deleted` });
  } catch (err) {
    res.status(500).json({ message: 'Could not delete the course offering' });
  }
};

// DELETE /api/offerings/:id/slots/:slotId - Req 26
exports.deleteSlot = async (req, res) => {
  try {
    const offering = await findOffering(req.params.id);
    const slot = offering && offering.slots.id(req.params.slotId);
    if (!slot) return res.status(404).json({ message: 'Slot not found' });

    const result = await CourseOffering.updateOne(
      { _id: offering._id, slots: { $elemMatch: { _id: slot._id, assignedCount: 0 } } },
      { $pull: { slots: { _id: slot._id } } }
    );
    if (!result.modifiedCount) {
      return res.status(409).json({
        message: `${slot.type} group ${slot.groupNumber} has students assigned. Move or remove those assignments first.`,
      });
    }
    res.json(await findOffering(offering._id));
  } catch (err) {
    res.status(500).json({ message: 'Could not delete the slot' });
  }
};

// PATCH /api/offerings/publication  body: { ids: [offeringId...], published: true | false }
// Req 27: publish or unpublish one, several or all offerings of a term. Offerings that
// cannot change are skipped with a reason; the rest are updated.
exports.setPublication = async (req, res) => {
  try {
    const { ids, published } = req.body;
    if (typeof published !== 'boolean') return res.status(400).json({ message: 'published must be true or false' });
    if (!Array.isArray(ids) || !ids.length || !ids.every((id) => mongoose.isValidObjectId(id))) {
      return res.status(400).json({ message: 'Choose at least one course offering' });
    }

    const offerings = await CourseOffering.find({ _id: { $in: ids } }).populate('course', 'code');
    const updated = [];
    const skipped = [];
    for (const o of offerings) {
      if (o.published === published) continue;
      if (published && !o.slots.length) {
        skipped.push({ id: o._id, code: o.course.code, reason: 'has no lecture, tutorial or lab slots yet' });
        continue;
      }
      // Unpublishing would invalidate the schedules of students assigned to its slots, so it
      // only happens while none are assigned (checked in the same update). Once schedules
      // exist (reqs 30, 76), this can also check active or processed schedules.
      const filter = published
        ? { _id: o._id }
        : { _id: o._id, slots: { $not: { $elemMatch: { assignedCount: { $gt: 0 } } } } };
      const result = await CourseOffering.updateOne(filter, { $set: { published } });
      if (result.modifiedCount) updated.push(o.course.code);
      else skipped.push({ id: o._id, code: o.course.code, reason: 'has students already scheduled in it' });
    }

    const action = published ? 'Published' : 'Unpublished';
    res.json({
      message: updated.length ? `${action} ${updated.join(', ')}` : `Nothing was ${action.toLowerCase()}`,
      updated,
      skipped,
    });
  } catch (err) {
    res.status(500).json({ message: 'Could not change the publication status' });
  }
};
