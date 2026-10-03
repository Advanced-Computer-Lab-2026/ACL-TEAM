const mongoose = require('mongoose');
const Course = require('../models/Course');

// Req 18, 19, 20 - Member 7
const COURSE_TYPES = ['core', 'elective', 'huma'];
const MAJORS = ['CS', 'DMET'];
const SEASONS = ['Winter', 'Spring', 'Summer'];
const COURSE_FIELDS = [
  'code', 'name', 'creditHours', 'lectureHours', 'tutorialHours', 'labHours',
  'type', 'faculty', 'majors', 'recommendedSemester', 'offeringSeason', 'prerequisites',
];

const text = (value) => (typeof value === 'string' ? value.trim() : '');

const list = (value) => {
  const items = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
  return [...new Set(items.map(text).filter(Boolean))];
};

const number = (input, field, label, errors, { required = false, integer = false, min = 0, max } = {}) => {
  if (input[field] === undefined || input[field] === null || input[field] === '') {
    if (required) errors[field] = `${label} is required`;
    return required ? undefined : 0;
  }

  const value = Number(input[field]);
  if (!Number.isFinite(value)) errors[field] = `${label} must be a number`;
  else if (integer && !Number.isInteger(value)) errors[field] = `${label} must be a whole number`;
  else if (value < min || (max !== undefined && value > max)) {
    errors[field] = max === undefined
      ? `${label} cannot be less than ${min}`
      : `${label} must be between ${min} and ${max}`;
  }
  return value;
};

// Returns normalized values plus field-keyed errors so the client can show each
// problem beside the corresponding form control.
const validateCourse = (input) => {
  const errors = {};
  const values = {
    code: text(input.code),
    name: text(input.name),
    type: input.type,
    faculty: text(input.faculty) || 'MET',
  };

  if (!values.code) errors.code = 'Course code is required';
  if (!values.name) errors.name = 'Course name is required';
  if (!COURSE_TYPES.includes(values.type)) errors.type = 'Choose core, elective or HUMA';

  values.creditHours = number(input, 'creditHours', 'Credit hours', errors, { required: true });
  values.lectureHours = number(input, 'lectureHours', 'Lecture hours', errors);
  values.tutorialHours = number(input, 'tutorialHours', 'Tutorial hours', errors);
  values.labHours = number(input, 'labHours', 'Lab hours', errors);
  values.totalHours = values.lectureHours + values.tutorialHours + values.labHours;

  if (input.recommendedSemester === undefined || input.recommendedSemester === null || input.recommendedSemester === '') {
    values.recommendedSemester = null;
  } else {
    values.recommendedSemester = number(
      input, 'recommendedSemester', 'Recommended semester', errors,
      { integer: true, min: 1, max: 10 }
    );
  }

  values.majors = list(input.majors);
  const badMajors = values.majors.filter((major) => !MAJORS.includes(major));
  if (badMajors.length) errors.majors = `Unknown major: ${badMajors.join(', ')}`;

  values.offeringSeason = list(input.offeringSeason);
  const badSeasons = values.offeringSeason.filter((season) => !SEASONS.includes(season));
  if (badSeasons.length) errors.offeringSeason = `Unknown season: ${badSeasons.join(', ')}`;

  values.prerequisites = list(input.prerequisites);
  if (values.prerequisites.includes(values.code)) {
    errors.prerequisites = 'A course cannot be its own prerequisite';
  }

  return { values, errors };
};
exports.validateCourse = validateCourse;

const invalid = (res, errors) =>
  res.status(400).json({ message: 'Please fix the highlighted fields', errors });

const duplicate = (res, code) =>
  res.status(409).json({
    message: `A course with code ${code || 'that value'} already exists`,
    errors: { code: 'Course codes must be unique' },
  });

const currentValues = (course) => {
  const values = {};
  for (const field of COURSE_FIELDS) values[field] = course[field];
  return values;
};

// GET /api/courses - any logged-in user may read the catalogue.
exports.listCourses = async (req, res) => {
  try {
    const courses = await Course.find().sort({ code: 1 });
    res.json(courses);
  } catch (err) {
    res.status(500).json({ message: 'Could not load the course catalogue' });
  }
};

// GET /api/courses/:id
exports.getCourse = async (req, res) => {
  try {
    const course = mongoose.isValidObjectId(req.params.id) && (await Course.findById(req.params.id));
    if (!course) return res.status(404).json({ message: 'Course not found' });
    res.json(course);
  } catch (err) {
    res.status(500).json({ message: 'Could not load the course' });
  }
};

// POST /api/courses - Req 18, Administrator.
exports.createCourse = async (req, res) => {
  try {
    const { values, errors } = validateCourse(req.body);
    if (Object.keys(errors).length) return invalid(res, errors);

    if (await Course.findOne({ code: values.code })) return duplicate(res, values.code);

    const course = await Course.create(values);
    res.status(201).json(course);
  } catch (err) {
    if (err.code === 11000) return duplicate(res, req.body.code);
    res.status(500).json({ message: 'Could not create the course' });
  }
};

// PUT /api/courses/:id - Req 20, Administrator. Missing fields retain their value.
exports.updateCourse = async (req, res) => {
  try {
    const course = mongoose.isValidObjectId(req.params.id) && (await Course.findById(req.params.id));
    if (!course) return res.status(404).json({ message: 'Course not found' });

    const { values, errors } = validateCourse({ ...currentValues(course), ...req.body });
    if (Object.keys(errors).length) return invalid(res, errors);

    const clash = await Course.findOne({ _id: { $ne: course._id }, code: values.code });
    if (clash) return duplicate(res, values.code);

    course.set(values);
    await course.save();
    res.json(course);
  } catch (err) {
    if (err.code === 11000) return duplicate(res, req.body.code);
    res.status(500).json({ message: 'Could not update the course' });
  }
};

exports.ping = (req, res) => res.json({ module: 'courses' });
