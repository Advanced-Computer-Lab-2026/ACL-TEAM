const mongoose = require('mongoose');
const Course = require('../models/Course');
const Term = require('../models/Term');
const CourseOffering = require('../models/CourseOffering');

const text = (value) => (typeof value === 'string' ? value.trim() : '');
const overlaps = (a, b) => a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime;
const slotLabel = (code, slot) =>
  `${code} ${slot.type} ${slot.groupNumber} (${slot.day} ${slot.startTime}-${slot.endTime}, ${slot.room})`;

const validateSlots = (input) => {
  const errors = {};
  if (!Array.isArray(input) || input.length === 0) {
    return { slots: [], errors: { slots: 'Add at least one lecture, tutorial or lab slot' } };
  }

  const slots = input.map((raw, index) => {
    const prefix = `slots.${index}`;
    const slot = {
      type: raw && raw.type,
      groupNumber: Number(raw && raw.groupNumber),
      day: raw && raw.day,
      startTime: text(raw && raw.startTime),
      endTime: text(raw && raw.endTime),
      room: text(raw && raw.room),
      maxCapacity: Number(raw && raw.maxCapacity),
      assignedCount: 0,
    };

    if (!CourseOffering.SLOT_TYPES.includes(slot.type)) errors[`${prefix}.type`] = 'Choose Lecture, Tutorial or Lab';
    if (!Number.isInteger(slot.groupNumber) || slot.groupNumber < 1) errors[`${prefix}.groupNumber`] = 'Use a whole number of 1 or more';
    if (!CourseOffering.DAYS.includes(slot.day)) errors[`${prefix}.day`] = 'Choose a teaching day (Saturday to Thursday)';
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(slot.startTime)) errors[`${prefix}.startTime`] = 'Enter a valid start time';
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(slot.endTime)) errors[`${prefix}.endTime`] = 'Enter a valid end time';
    else if (slot.startTime && slot.endTime <= slot.startTime) errors[`${prefix}.endTime`] = 'End time must be after the start time';
    if (!slot.room) errors[`${prefix}.room`] = 'Room is required';
    if (!Number.isInteger(slot.maxCapacity) || slot.maxCapacity < 1) errors[`${prefix}.maxCapacity`] = 'Use a whole number of 1 or more';
    return slot;
  });

  slots.forEach((slot, index) => {
    if (slots.some((other, otherIndex) => otherIndex < index && other.type === slot.type && other.groupNumber === slot.groupNumber)) {
      errors[`slots.${index}.groupNumber`] = `${slot.type} group ${slot.groupNumber} already exists in this offering`;
    }
    if (slots.some((other, otherIndex) => otherIndex < index && other.room === slot.room && overlaps(slot, other))) {
      errors[`slots.${index}.room`] = `${slot.room} is already used by another slot in this offering at that time`;
    }
  });

  return { slots, errors };
};

const cleanInstructors = (value) => {
  const items = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
  return [...new Set(items.map(text).filter(Boolean))];
};

const cleanGroups = (value, errors) => {
  if (!Array.isArray(value)) return [];
  const groups = value.map((group) => ({ major: group && group.major, semester: Number(group && group.semester) }));
  if (groups.some((group) => !['CS', 'DMET'].includes(group.major) || !Number.isInteger(group.semester) || group.semester < 1 || group.semester > 10)) {
    errors.eligibleGroups = 'Every eligible group needs a CS or DMET major and a semester from 1 to 10';
  }
  return groups;
};

const findClashes = async ({ term, slots, instructors }) => {
  const offerings = await CourseOffering.find({ term }).populate('course', 'code');
  const clashes = [];
  for (const slot of slots) {
    for (const offering of offerings) {
      for (const other of offering.slots || []) {
        if (!overlaps(slot, other)) continue;
        if (slot.room === other.room) {
          clashes.push(`Room ${slot.room} is already used by ${slotLabel(offering.course.code, other)}`);
        }
        const shared = slot.type === 'Lecture' && other.type === 'Lecture'
          ? instructors.filter((name) => (offering.instructors || []).includes(name))
          : [];
        if (shared.length) clashes.push(`${shared.join(', ')} already teaches ${slotLabel(offering.course.code, other)}`);
      }
    }
  }
  return [...new Set(clashes)];
};

const populated = (query) => query.populate('course', 'code name creditHours').populate('term', 'name academicYear');

// POST /api/offerings - Req 22: create a course offering with its initial slots.
exports.createOffering = async (req, res) => {
  try {
    const errors = {};
    const courseId = req.body.course;
    const termId = req.body.term;
    if (!mongoose.isValidObjectId(courseId)) errors.course = 'Choose a course';
    if (!mongoose.isValidObjectId(termId)) errors.term = 'Choose an academic term';
    const { slots, errors: slotErrors } = validateSlots(req.body.slots);
    Object.assign(errors, slotErrors);
    const instructors = cleanInstructors(req.body.instructors);
    const eligibleGroups = cleanGroups(req.body.eligibleGroups, errors);
    if (Object.keys(errors).length) return res.status(400).json({ message: 'Please fix the highlighted fields', errors });

    const [course, term] = await Promise.all([Course.findById(courseId), Term.findById(termId)]);
    if (!course) errors.course = 'Course not found';
    if (!term) errors.term = 'Academic term not found';
    if (course && term && !(course.offeringSeason || []).includes(term.name)) {
      errors.course = `${course.code} is not offered in ${term.name}`;
    }
    if (Object.keys(errors).length) return res.status(400).json({ message: 'Please fix the highlighted fields', errors });

    if (await CourseOffering.findOne({ course: courseId, term: termId })) {
      return res.status(409).json({
        message: `${course.code} already has an offering in ${term.name} ${term.academicYear}`,
        errors: { course: 'Choose a course that is not already offered in this term' },
      });
    }

    const clashes = await findClashes({ term: termId, slots, instructors });
    if (clashes.length) return res.status(409).json({ message: 'The slots conflict with the current timetable', clashes });

    const created = await CourseOffering.create({
      course: courseId, term: termId, instructors, eligibleGroups, slots, published: false,
    });
    res.status(201).json(await populated(CourseOffering.findById(created._id)));
  } catch (err) {
    if (err.code === 11000) {
      return res.status(409).json({ message: 'That course already has an offering in the selected term' });
    }
    res.status(500).json({ message: 'Could not create the course offering' });
  }
};

// GET /api/offerings/term/:termId - Req 23: view every offering in one term.
exports.listOfferings = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.termId)) return res.status(400).json({ message: 'Invalid academic term' });
    const offerings = await populated(CourseOffering.find({ term: req.params.termId })).sort({ createdAt: 1 });
    offerings.sort((a, b) => a.course.code.localeCompare(b.course.code));
    res.json(offerings);
  } catch (err) {
    res.status(500).json({ message: 'Could not load course offerings' });
  }
};

// GET /api/offerings/:id - Req 23: view one offering and all of its slots.
exports.getOffering = async (req, res) => {
  try {
    const offering = mongoose.isValidObjectId(req.params.id) && (await populated(CourseOffering.findById(req.params.id)));
    if (!offering) return res.status(404).json({ message: 'Course offering not found' });
    res.json(offering);
  } catch (err) {
    res.status(500).json({ message: 'Could not load the course offering' });
  }
};

exports.validateSlots = validateSlots;
exports.ping = (req, res) => res.json({ module: 'offerings' });
