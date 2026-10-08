const mongoose = require('mongoose');
const StandardScheduleGroup = require('../models/StandardScheduleGroup');
const CourseOffering = require('../models/CourseOffering');
const Term = require('../models/Term');

// Req 28, 29 - Coordinator creates and updates the standard schedule template of a
// normal-student group (major + semester + study group) in one academic term.
// Templates are stored in the existing StandardScheduleGroup collection so that
// Req 30 (assigning students) uses exactly what the coordinator saved here.
// A template only references offering slots by id; slot details stay on the offering.

const MAJORS = ['CS', 'DMET'];
const STATUSES = ['Draft', 'Published'];
const idIsValid = (id) => mongoose.isValidObjectId(id);

const toMinutes = (time) => {
  const [hours, mins] = String(time).split(':').map(Number);
  return hours * 60 + mins;
};

const statusOf = (template) => (template.published ? 'Published' : 'Draft');

// Same naming as the seeded groups ("CS Semester 3 A" for group 1), so the
// existing unique index on term + major + semester + name also blocks duplicates.
const groupLetter = (groupNumber) => (groupNumber <= 26 ? String.fromCharCode(64 + groupNumber) : String(groupNumber));
const templateName = (major, semester, groupNumber) => `${major} Semester ${semester} ${groupLetter(groupNumber)}`;

const slotView = (slot) => ({
  _id: slot._id,
  type: slot.type,
  groupNumber: slot.groupNumber,
  day: slot.day,
  startTime: slot.startTime,
  endTime: slot.endTime,
  room: slot.room,
});

// Shapes a template (with populated offerings) for the UI.
function templateView(template) {
  const courses = (template.courses || []).map((item) => {
    const offering = item.offering && item.offering._id ? item.offering : null;
    const selected = new Set((item.slotIds || []).map(String));
    const slots = offering ? (offering.slots || []).filter((slot) => selected.has(String(slot._id))).map(slotView) : [];
    return {
      offering: offering ? offering._id : item.offering,
      course: offering && offering.course ? { _id: offering.course._id, code: offering.course.code, name: offering.course.name } : null,
      offeringPublished: offering ? Boolean(offering.published) : false,
      slotIds: item.slotIds,
      slots,
    };
  });
  return {
    _id: template._id,
    term: template.term,
    major: template.major,
    semester: template.semester,
    groupNumber: template.groupNumber,
    name: template.name,
    status: statusOf(template),
    published: Boolean(template.published),
    courseCodes: courses.map((c) => c.course && c.course.code).filter(Boolean).sort(),
    courses,
    createdAt: template.createdAt,
    updatedAt: template.updatedAt,
  };
}

const populateTemplate = (query) => query
  .populate('term', 'name academicYear')
  .populate({ path: 'courses.offering', select: 'course term published slots', populate: { path: 'course', select: 'code name' } });

// Checks the request body. Returns { errors, value } where value is ready to save.
async function validateTemplate(body, currentId = null) {
  const errors = [];
  const term = body.term;
  const major = body.major;
  const semester = Number(body.semester);
  const groupNumber = Number(body.groupNumber);
  const status = body.status === undefined ? 'Draft' : body.status;
  const courses = Array.isArray(body.courses) ? body.courses : [];

  if (!idIsValid(term)) errors.push('Choose an academic term');
  if (!MAJORS.includes(major)) errors.push('Major must be CS or DMET');
  if (!Number.isInteger(semester) || semester < 1 || semester > 10) errors.push('Semester must be a whole number from 1 to 10');
  if (!Number.isInteger(groupNumber) || groupNumber < 1) errors.push('Study group must be a whole number of 1 or more');
  if (!STATUSES.includes(status)) errors.push('Status must be Draft or Published');
  if (!courses.length) errors.push('Add at least one course to the template');
  if (errors.length) return { errors };

  const termDoc = await Term.findById(term).select('_id');
  if (!termDoc) return { errors: ['Academic term not found'] };

  // No duplicate template for the same term + major + semester + group
  const name = templateName(major, semester, groupNumber);
  const duplicateQuery = { term, major, semester, $or: [{ groupNumber }, { name }] };
  if (currentId) duplicateQuery._id = { $ne: currentId };
  const duplicate = await StandardScheduleGroup.findOne(duplicateQuery).select('_id');
  if (duplicate) {
    return { errors: [`A template for ${major} semester ${semester} group ${groupNumber} already exists in this term`], duplicate: true };
  }

  // No course (offering) twice
  const offeringIds = courses.map((item) => String(item && item.offering));
  if (offeringIds.some((id) => !idIsValid(id))) return { errors: ['Every course must have a valid course offering'] };
  if (new Set(offeringIds).size !== offeringIds.length) errors.push('A course appears more than once in the template');

  const offerings = await CourseOffering.find({ _id: { $in: offeringIds } }).populate('course', 'code name');
  const byId = new Map(offerings.map((offering) => [String(offering._id), offering]));

  const chosen = []; // every selected slot, for the overlap check
  const value = [];
  const seenCourses = new Set();
  for (const item of courses) {
    const offering = byId.get(String(item.offering));
    if (!offering) { errors.push('A selected course offering no longer exists'); continue; }
    const code = offering.course ? offering.course.code : 'A course';
    if (String(offering.term) !== String(term)) { errors.push(`${code} is not offered in the selected term`); continue; }
    if (!offering.published) { errors.push(`${code} is not published yet. Only published course offerings can be used`); continue; }
    const courseKey = String(offering.course ? offering.course._id : offering._id);
    if (seenCourses.has(courseKey)) { errors.push(`${code} appears more than once in the template`); continue; }
    seenCourses.add(courseKey);

    const slotIds = [...new Set((Array.isArray(item.slotIds) ? item.slotIds : []).map(String))];
    const slots = [];
    let slotProblem = false;
    for (const slotId of slotIds) {
      const slot = idIsValid(slotId) ? offering.slots.id(slotId) : null;
      if (!slot) { errors.push(`A selected slot does not belong to ${code} in this term`); slotProblem = true; break; }
      slots.push(slot);
    }
    if (slotProblem) continue;

    // One lecture, one tutorial and one lab group for every type the offering has
    for (const type of CourseOffering.SLOT_TYPES) {
      const offered = offering.slots.some((slot) => slot.type === type);
      const picked = slots.filter((slot) => slot.type === type).length;
      if (offered && picked === 0) errors.push(`Choose a ${type.toLowerCase()} group for ${code}`);
      if (picked > 1) errors.push(`Choose only one ${type.toLowerCase()} group for ${code}`);
    }
    if (!slots.length && !offering.slots.length) errors.push(`${code} has no lecture, tutorial or lab slots yet`);

    slots.forEach((slot) => chosen.push({ code, slot }));
    value.push({ offering: offering._id, slotIds: slots.map((slot) => slot._id) });
  }

  // No two selected slots overlap in time
  for (let i = 0; i < chosen.length; i += 1) {
    for (let j = i + 1; j < chosen.length; j += 1) {
      const a = chosen[i];
      const b = chosen[j];
      if (a.slot.day !== b.slot.day) continue;
      if (toMinutes(a.slot.startTime) < toMinutes(b.slot.endTime) && toMinutes(b.slot.startTime) < toMinutes(a.slot.endTime)) {
        errors.push(`${a.code} ${a.slot.type} (group ${a.slot.groupNumber}) overlaps with ${b.code} ${b.slot.type} (group ${b.slot.groupNumber}) on ${a.slot.day} ${a.slot.startTime}-${a.slot.endTime}`);
      }
    }
  }

  if (errors.length) return { errors: [...new Set(errors)] };
  return { errors: [], value: { term, major, semester, groupNumber, name, published: status === 'Published', courses: value } };
}

const sendValidationError = (res, result) => res.status(result.duplicate ? 409 : 400).json({
  message: result.errors.length === 1 ? result.errors[0] : 'The template could not be saved',
  errors: result.errors,
});

const isDuplicateKey = (err) => err && err.code === 11000;
const DUPLICATE_MESSAGE = 'A template for this major, semester and group already exists in this term';

// GET /api/standard-schedule-groups/templates/offerings?term=<termId>
// Published offerings of a term with their slots, for building a template.
exports.listTermOfferings = async (req, res) => {
  if (!idIsValid(req.query.term)) return res.status(400).json({ message: 'Choose an academic term' });
  try {
    const offerings = await CourseOffering.find({ term: req.query.term, published: true })
      .select('course term published eligibleGroups slots')
      .populate('course', 'code name')
      .lean();
    offerings.sort((a, b) => String(a.course && a.course.code).localeCompare(String(b.course && b.course.code)));
    return res.json({
      offerings: offerings.map((offering) => ({
        _id: offering._id,
        course: offering.course ? { _id: offering.course._id, code: offering.course.code, name: offering.course.name } : null,
        eligibleGroups: offering.eligibleGroups || [],
        slots: (offering.slots || []).map(slotView),
      })),
    });
  } catch (err) {
    console.error('Could not load term offerings:', err.message);
    return res.status(500).json({ message: 'Could not load course offerings' });
  }
};

// GET /api/standard-schedule-groups/templates?term=&major=&semester=&status=
// Every template (draft and published) for the coordinator.
exports.listTemplates = async (req, res) => {
  const query = {};
  if (req.query.term) {
    if (!idIsValid(req.query.term)) return res.status(400).json({ message: 'Invalid academic term' });
    query.term = req.query.term;
  }
  if (req.query.major) {
    if (!MAJORS.includes(req.query.major)) return res.status(400).json({ message: 'Invalid major' });
    query.major = req.query.major;
  }
  if (req.query.semester) {
    if (!Number.isInteger(Number(req.query.semester))) return res.status(400).json({ message: 'Invalid semester' });
    query.semester = Number(req.query.semester);
  }
  if (req.query.status) {
    if (!STATUSES.includes(req.query.status)) return res.status(400).json({ message: 'Invalid status' });
    query.published = req.query.status === 'Published';
  }
  try {
    const templates = await populateTemplate(StandardScheduleGroup.find(query)).sort({ major: 1, semester: 1, groupNumber: 1, name: 1 }).lean();
    return res.json({ templates: templates.map(templateView) });
  } catch (err) {
    console.error('Could not load schedule templates:', err.message);
    return res.status(500).json({ message: 'Could not load schedule templates' });
  }
};

// GET /api/standard-schedule-groups/templates/:id
exports.getTemplate = async (req, res) => {
  if (!idIsValid(req.params.id)) return res.status(400).json({ message: 'Invalid template' });
  try {
    const template = await populateTemplate(StandardScheduleGroup.findById(req.params.id)).lean();
    if (!template) return res.status(404).json({ message: 'Schedule template not found' });
    return res.json({ template: templateView(template) });
  } catch (err) {
    console.error('Could not load schedule template:', err.message);
    return res.status(500).json({ message: 'Could not load the schedule template' });
  }
};

// POST /api/standard-schedule-groups/templates   (Req 28)
exports.createTemplate = async (req, res) => {
  try {
    const result = await validateTemplate(req.body || {});
    if (result.errors.length) return sendValidationError(res, result);
    const created = await StandardScheduleGroup.create(result.value);
    const template = await populateTemplate(StandardScheduleGroup.findById(created._id)).lean();
    return res.status(201).json({ message: `Created ${created.name}`, template: templateView(template) });
  } catch (err) {
    if (isDuplicateKey(err)) return res.status(409).json({ message: DUPLICATE_MESSAGE, errors: [DUPLICATE_MESSAGE] });
    console.error('Could not create schedule template:', err.message);
    return res.status(500).json({ message: 'Could not create the schedule template' });
  }
};

// PUT /api/standard-schedule-groups/templates/:id   (Req 29)
exports.updateTemplate = async (req, res) => {
  if (!idIsValid(req.params.id)) return res.status(400).json({ message: 'Invalid template' });
  try {
    const existing = await StandardScheduleGroup.findById(req.params.id);
    if (!existing) return res.status(404).json({ message: 'Schedule template not found' });
    const result = await validateTemplate(req.body || {}, existing._id);
    if (result.errors.length) return sendValidationError(res, result);
    existing.set(result.value);
    await existing.save();
    const template = await populateTemplate(StandardScheduleGroup.findById(existing._id)).lean();
    return res.json({ message: `Updated ${existing.name}`, template: templateView(template) });
  } catch (err) {
    if (isDuplicateKey(err)) return res.status(409).json({ message: DUPLICATE_MESSAGE, errors: [DUPLICATE_MESSAGE] });
    console.error('Could not update schedule template:', err.message);
    return res.status(500).json({ message: 'Could not update the schedule template' });
  }
};

exports.validateTemplate = validateTemplate;
exports.templateName = templateName;
