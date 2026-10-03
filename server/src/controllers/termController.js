const mongoose = require('mongoose');
const Term = require('../models/Term');

// Req 16, 17 - Member 6
const SEASONS = ['Winter', 'Spring', 'Summer'];
const DATE_FIELDS = {
  termStart: 'Term start',
  termEnd: 'Term end',
  teachingStart: 'Teaching start',
  teachingEnd: 'Teaching end',
  advisingDeadline: 'Advising deadline',
  swapDeadline: 'Swap deadline',
};

// Checks a full set of term values. Returns { values, errors } where errors is keyed
// by field name so the form can show each message next to its input.
const validateTerm = (input) => {
  const errors = {};
  const values = {
    academicYear: typeof input.academicYear === 'string' ? input.academicYear.trim() : '',
    name: input.name,
  };

  const yearMatch = values.academicYear.match(/^(\d{4})\/(\d{4})$/);
  if (!yearMatch) {
    errors.academicYear = 'Use the format YYYY/YYYY, e.g. 2026/2027';
  } else if (Number(yearMatch[2]) !== Number(yearMatch[1]) + 1) {
    errors.academicYear = 'The second year must directly follow the first, e.g. 2026/2027';
  }
  if (!SEASONS.includes(values.name)) errors.name = 'Choose Winter, Spring or Summer';

  for (const [field, label] of Object.entries(DATE_FIELDS)) {
    const date = input[field] ? new Date(input[field]) : null;
    if (!date || Number.isNaN(date.getTime())) errors[field] = `${label} is required`;
    else values[field] = date;
  }

  const v = values;
  const has = (...fields) => fields.every((f) => v[f]);
  if (has('termStart', 'termEnd') && v.termEnd <= v.termStart) {
    errors.termEnd = 'Term end must be after term start';
  }
  if (has('teachingStart', 'teachingEnd') && v.teachingEnd <= v.teachingStart) {
    errors.teachingEnd = 'Teaching end must be after teaching start';
  }
  if (has('termStart', 'teachingStart') && !errors.teachingStart && v.teachingStart < v.termStart) {
    errors.teachingStart = 'Teaching cannot start before the term starts';
  }
  if (has('termEnd', 'teachingEnd') && !errors.teachingEnd && v.teachingEnd > v.termEnd) {
    errors.teachingEnd = 'Teaching cannot end after the term ends';
  }
  for (const field of ['advisingDeadline', 'swapDeadline']) {
    if (has(field, 'teachingEnd') && v[field] > v.teachingEnd) {
      errors[field] = `${DATE_FIELDS[field]} must be before teaching ends`;
    }
  }
  // Only compare against the academic year once the year itself is valid
  if (yearMatch && !errors.academicYear && v.termStart) {
    const year = v.termStart.getUTCFullYear();
    if (year !== Number(yearMatch[1]) && year !== Number(yearMatch[2])) {
      errors.termStart = `Term start must fall within ${values.academicYear}`;
    }
  }

  return { values, errors };
};
exports.validateTerm = validateTerm;

const invalid = (res, errors) =>
  res.status(400).json({ message: 'Please fix the highlighted fields', errors });

const duplicate = (res, { name, academicYear }) =>
  res.status(409).json({
    message: `A ${name} term already exists for ${academicYear}`,
    errors: { name: 'This term already exists' },
  });

// GET /api/terms - any logged-in user (other modules need the terms), newest first
exports.listTerms = async (req, res) => {
  try {
    const terms = await Term.find().sort({ termStart: -1 });
    res.json(terms);
  } catch (err) {
    res.status(500).json({ message: 'Could not load academic terms' });
  }
};

// GET /api/terms/:id
exports.getTerm = async (req, res) => {
  try {
    const term = mongoose.isValidObjectId(req.params.id) && (await Term.findById(req.params.id));
    if (!term) return res.status(404).json({ message: 'Academic term not found' });
    res.json(term);
  } catch (err) {
    res.status(500).json({ message: 'Could not load the academic term' });
  }
};

// POST /api/terms - Req 16, Administrator
exports.createTerm = async (req, res) => {
  try {
    const { values, errors } = validateTerm(req.body);
    if (Object.keys(errors).length) return invalid(res, errors);

    if (await Term.findOne({ academicYear: values.academicYear, name: values.name })) {
      return duplicate(res, values);
    }
    const term = await Term.create(values);
    res.status(201).json(term);
  } catch (err) {
    if (err.code === 11000) return duplicate(res, req.body);
    res.status(500).json({ message: 'Could not create the academic term' });
  }
};

// PUT /api/terms/:id - Req 17, Administrator. Missing fields keep their current value.
exports.updateTerm = async (req, res) => {
  try {
    const term = mongoose.isValidObjectId(req.params.id) && (await Term.findById(req.params.id));
    if (!term) return res.status(404).json({ message: 'Academic term not found' });

    const current = { academicYear: term.academicYear, name: term.name };
    for (const field of Object.keys(DATE_FIELDS)) current[field] = term[field];
    const { values, errors } = validateTerm({ ...current, ...req.body });
    if (Object.keys(errors).length) return invalid(res, errors);

    const clash = await Term.findOne({
      _id: { $ne: term._id },
      academicYear: values.academicYear,
      name: values.name,
    });
    if (clash) return duplicate(res, values);

    term.set(values);
    await term.save();
    res.json(term);
  } catch (err) {
    if (err.code === 11000) return duplicate(res, req.body);
    res.status(500).json({ message: 'Could not update the academic term' });
  }
};

exports.ping = (req, res) => res.json({ module: 'terms' });
