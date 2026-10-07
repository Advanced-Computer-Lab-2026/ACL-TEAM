// Pure CSV parsing + validation for the course import. No React, no Node APIs.
// CommonJS copy of client/.../courseCsv.js. Keep both files identical apart from export syntax.
// Field names and allowed values match server/models/Course.js.

const COLUMNS = [
  { key: 'code', header: 'course_code', required: true },
  { key: 'name', header: 'name', required: true },
  { key: 'creditHours', header: 'credit_hours', required: true },
  { key: 'type', header: 'course_type', required: true },
  { key: 'majors', header: 'faculty_major', required: true },
  { key: 'semester', header: 'recommended_semester', required: true }, // value may be blank
  { key: 'season', header: 'offering_season', required: true },
  { key: 'prerequisites', header: 'prerequisites', required: false },
  { key: 'lectureHours', header: 'lecture_hours', required: false },
  { key: 'tutorialHours', header: 'tutorial_hours', required: false },
  { key: 'labHours', header: 'lab_hours', required: false },
];

const COURSE_TYPES = ['core', 'elective', 'huma'];
const MAJORS = ['CS', 'DMET'];
const SEASONS = ['Winter', 'Spring', 'Summer'];
const MAX_ROWS = 1000;

const TEMPLATE_CSV =
  COLUMNS.map((c) => c.header).join(',') +
  '\nCSEN 102,Introduction to Computer Science,6,core,CS;DMET,1,Winter,,2,2,2' +
  '\nCSEN 202,Introduction to Computer Programming,6,core,CS;DMET,2,Spring,CSEN 102,2,2,2\n';

// Handles quoted fields, escaped quotes (""), CRLF/LF and a leading BOM.
function parseCsv(text) {
  const src = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') inQuotes = false;
      else field += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field); field = '';
      rows.push(row); row = [];
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return { rows, unterminatedQuote: inQuotes };
}

const isInt = (v) => /^\d+$/.test(v);
const tidy = (v) => v.trim().replace(/\s+/g, ' ');           // "CSEN   102 " -> "CSEN 102"
const list = (v) => v.split(/[;|]/).map(tidy).filter(Boolean);

/**
 * @param {string} text  raw CSV text
 * @param {Iterable<string>} existingCodes  course codes already in the database (any casing)
 */
function validateCourseCsv(text, existingCodes = []) {
  const result = { fileErrors: [], rowErrors: [], courses: [], created: 0, updated: 0 };
  const { rows, unterminatedQuote } = parseCsv(text);

  if (unterminatedQuote) result.fileErrors.push('A quoted value is never closed. Check for a stray " character.');
  const nonEmpty = rows.map((r, i) => ({ r, line: i + 1 })).filter(({ r }) => r.some((c) => c.trim() !== ''));
  if (nonEmpty.length === 0) { result.fileErrors.push('The file is empty.'); return result; }

  const headers = nonEmpty[0].r.map((h) => h.trim().toLowerCase());
  const idx = {};
  for (const col of COLUMNS) idx[col.key] = headers.indexOf(col.header);

  const missing = COLUMNS.filter((c) => c.required && idx[c.key] === -1).map((c) => c.header);
  if (missing.length) result.fileErrors.push(`Missing required column${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}.`);

  const hourKeys = ['lectureHours', 'tutorialHours', 'labHours'];
  const hourCols = hourKeys.filter((k) => idx[k] !== -1).length;
  const hasHours = hourCols === 3;
  if (hourCols > 0 && hourCols < 3)
    result.fileErrors.push('Hours columns must come together: include lecture_hours, tutorial_hours and lab_hours, or none of them.');

  if (result.fileErrors.length) return result;

  const dataRows = nonEmpty.slice(1);
  if (dataRows.length === 0) { result.fileErrors.push('The file has a header but no course rows.'); return result; }
  if (dataRows.length > MAX_ROWS) { result.fileErrors.push(`The file has ${dataRows.length} rows. The limit is ${MAX_ROWS}.`); return result; }

  const get = (r, key) => (idx[key] === -1 ? '' : (r[idx[key]] ?? '').trim());
  const err = (line, field, message) => result.rowErrors.push({ line, field, message });

  // Course codes are case-sensitive in storage ("CHEMp 102") but matched ignoring case,
  // so "chemp 102" updates "CHEMp 102" instead of creating a near-duplicate.
  const existing = new Map();
  for (const c of existingCodes) existing.set(c.toLowerCase(), c);

  // Pass 1: field checks and duplicates inside the file
  const seen = new Map(); // lower-case code -> { line, code } of its first row
  const parsed = [];
  for (const { r, line } of dataRows) {
    const typed = tidy(get(r, 'code'));
    const key = typed.toLowerCase();
    const code = existing.get(key) ?? typed;
    const course = { line, code, isNew: !existing.has(key) };

    if (!typed) err(line, 'course_code', 'Course code is required.');
    else if (!/^[A-Za-z][A-Za-z0-9 _-]{1,29}$/.test(typed)) err(line, 'course_code', 'Start with a letter. Use letters, numbers, spaces, hyphens or underscores (2–30 characters).');
    else if (seen.has(key)) err(line, 'course_code', `Duplicate of ${seen.get(key).code} on line ${seen.get(key).line}.`);
    else seen.set(key, { line, code });

    course.name = tidy(get(r, 'name'));
    if (!course.name) err(line, 'name', 'Name is required.');
    else if (course.name.length > 150) err(line, 'name', 'Name must be 150 characters or fewer.');

    const credit = get(r, 'creditHours');
    course.creditHours = +credit;
    if (!credit) err(line, 'credit_hours', 'Credit hours are required.');
    else if (!isInt(credit) || +credit < 1 || +credit > 12) err(line, 'credit_hours', 'Credit hours must be a whole number from 1 to 12.');

    const type = get(r, 'type').toLowerCase();
    course.type = type;
    if (!type) err(line, 'course_type', 'Course type is required.');
    else if (!COURSE_TYPES.includes(type)) err(line, 'course_type', `"${get(r, 'type')}" is not valid. Use core, elective or huma.`);

    const majors = [...new Set(list(get(r, 'majors')).map((m) => m.toUpperCase()))];
    course.majors = majors;
    if (majors.length === 0) err(line, 'faculty_major', 'Faculty/major is required. Use CS, DMET or CS;DMET.');
    else {
      const bad = majors.filter((m) => !MAJORS.includes(m));
      if (bad.length) err(line, 'faculty_major', `${bad.join(', ')} not valid. Use CS, DMET or CS;DMET.`);
    }

    const sem = get(r, 'semester');
    course.recommendedSemester = sem === '' ? null : +sem;
    if (sem !== '' && (!isInt(sem) || +sem < 1 || +sem > 12)) err(line, 'recommended_semester', 'Semester must be a whole number from 1 to 12, or blank.');

    const seasons = [...new Set(list(get(r, 'season')).map((s) => SEASONS.find((x) => x.toLowerCase() === s.toLowerCase()) ?? s))];
    course.offeringSeason = seasons;
    if (seasons.length === 0) err(line, 'offering_season', 'Offering season is required. Use Winter, Spring, Summer, or several separated by ;.');
    else {
      const bad = seasons.filter((s) => !SEASONS.includes(s));
      if (bad.length) err(line, 'offering_season', `${bad.join(', ')} not valid. Use Winter, Spring or Summer.`);
    }

    if (hasHours) {
      const names = { lectureHours: 'lecture_hours', tutorialHours: 'tutorial_hours', labHours: 'lab_hours' };
      for (const k of hourKeys) {
        const v = get(r, k);
        course[k] = v === '' ? 0 : +v;
        if (v !== '' && (!isInt(v) || +v > 20)) err(line, names[k], 'Hours must be a whole number from 0 to 20, or blank.');
      }
      course.totalHours = course.lectureHours + course.tutorialHours + course.labHours;
    }

    course.rawPrereqs = list(get(r, 'prerequisites'));
    parsed.push(course);
  }

  // Pass 2: prerequisites may point at courses in the database or elsewhere in this file
  const known = new Map(existing);
  for (const c of parsed) if (!known.has(c.code.toLowerCase())) known.set(c.code.toLowerCase(), c.code);

  for (const c of parsed) {
    c.prerequisites = [];
    for (const p of c.rawPrereqs) {
      const canonical = known.get(p.toLowerCase());
      if (!canonical) err(c.line, 'prerequisites', `Prerequisite ${p} is not in the catalogue or this file.`);
      else if (canonical.toLowerCase() === c.code.toLowerCase()) err(c.line, 'prerequisites', 'A course cannot be its own prerequisite.');
      else if (!c.prerequisites.includes(canonical)) c.prerequisites.push(canonical);
    }
  }

  result.rowErrors.sort((a, b) => a.line - b.line);
  if (result.rowErrors.length === 0) {
    result.courses = parsed.map(({ line, rawPrereqs, ...c }) => c);
    result.hasHours = hasHours;
    result.created = result.courses.filter((c) => c.isNew).length;
    result.updated = result.courses.length - result.created;
  }
  return result;
}

module.exports = { COLUMNS, COURSE_TYPES, MAJORS, SEASONS, MAX_ROWS, TEMPLATE_CSV, parseCsv, validateCourseCsv };
