// Pure CSV parsing + validation for the course import.
// No React or browser APIs, so the same file can be reused on the server later.

export const COLUMNS = [
  { key: 'code', header: 'course_code', required: true },
  { key: 'name', header: 'name', required: true },
  { key: 'creditHours', header: 'credit_hours', required: true },
  { key: 'type', header: 'course_type', required: true },
  { key: 'faculty', header: 'faculty_major', required: true },
  { key: 'semester', header: 'recommended_semester', required: true },
  { key: 'season', header: 'offering_season', required: true },
  { key: 'prerequisites', header: 'prerequisites', required: false },
];

export const COURSE_TYPES = ['core', 'elective', 'huma'];
export const SEASONS = ['fall', 'spring', 'summer'];
export const MAX_ROWS = 1000;

export const TEMPLATE_CSV =
  COLUMNS.map((c) => c.header).join(',') +
  '\nCS101,Intro to Programming,3,core,Computer Science,1,fall,\n' +
  'CS201,Data Structures,3,core,Computer Science,3,spring,CS101\n';

// Handles quoted fields, escaped quotes (""), CRLF/LF and a leading BOM.
export function parseCsv(text) {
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

/**
 * @param {string} text            raw CSV text
 * @param {Set<string>} existingCodes  upper-case codes already in the catalogue
 * @returns {{ fileErrors: string[], rowErrors: {line:number, field:string, message:string}[],
 *             courses: object[], created: number, updated: number }}
 */
export function validateCourseCsv(text, existingCodes = new Set()) {
  const result = { fileErrors: [], rowErrors: [], courses: [], created: 0, updated: 0 };
  const { rows, unterminatedQuote } = parseCsv(text);

  if (unterminatedQuote) result.fileErrors.push('A quoted value is never closed. Check for a stray " character.');
  const nonEmpty = rows.map((r, i) => ({ r, line: i + 1 })).filter(({ r }) => r.some((c) => c.trim() !== ''));
  if (nonEmpty.length === 0) { result.fileErrors.push('The file is empty.'); return result; }

  // Header check
  const headers = nonEmpty[0].r.map((h) => h.trim().toLowerCase());
  const idx = {};
  for (const col of COLUMNS) idx[col.key] = headers.indexOf(col.header);
  const missing = COLUMNS.filter((c) => c.required && idx[c.key] === -1).map((c) => c.header);
  if (missing.length) result.fileErrors.push(`Missing required column${missing.length > 1 ? 's' : ''}: ${missing.join(', ')}.`);
  if (idx.prerequisites === -1) { /* optional column, fine */ }
  if (result.fileErrors.length) return result;

  const dataRows = nonEmpty.slice(1);
  if (dataRows.length === 0) { result.fileErrors.push('The file has a header but no course rows.'); return result; }
  if (dataRows.length > MAX_ROWS) { result.fileErrors.push(`The file has ${dataRows.length} rows. The limit is ${MAX_ROWS}.`); return result; }

  const get = (r, key) => (idx[key] === -1 ? '' : (r[idx[key]] ?? '').trim());
  const err = (line, field, message) => result.rowErrors.push({ line, field, message });

  // Pass 1: field-level checks and in-file duplicates
  const seen = new Map(); // code -> first line
  const parsed = [];
  for (const { r, line } of dataRows) {
    const code = get(r, 'code').toUpperCase();
    const course = {
      line, code,
      name: get(r, 'name'),
      creditHours: get(r, 'creditHours'),
      type: get(r, 'type').toLowerCase(),
      faculty: get(r, 'faculty'),
      semester: get(r, 'semester'),
      season: get(r, 'season').toLowerCase(),
      prerequisites: get(r, 'prerequisites').split(/[;|]/).map((p) => p.trim().toUpperCase()).filter(Boolean),
    };

    if (!code) err(line, 'course_code', 'Course code is required.');
    else if (!/^[A-Z0-9][A-Z0-9 _-]{1,19}$/.test(code)) err(line, 'course_code', 'Use 2–20 letters, numbers, spaces, hyphens or underscores.');
    else if (seen.has(code)) err(line, 'course_code', `Duplicate of ${code} on line ${seen.get(code)}.`);
    else seen.set(code, line);

    if (!course.name) err(line, 'name', 'Name is required.');
    else if (course.name.length > 150) err(line, 'name', 'Name must be 150 characters or fewer.');

    if (!course.creditHours) err(line, 'credit_hours', 'Credit hours are required.');
    else if (!isInt(course.creditHours) || +course.creditHours < 1 || +course.creditHours > 6)
      err(line, 'credit_hours', 'Credit hours must be a whole number from 1 to 6.');

    if (!course.type) err(line, 'course_type', 'Course type is required.');
    else if (!COURSE_TYPES.includes(course.type)) err(line, 'course_type', `"${get(r, 'type')}" is not valid. Use core, elective or huma.`);

    if (!course.faculty) err(line, 'faculty_major', 'Faculty/major is required.');

    if (!course.semester) err(line, 'recommended_semester', 'Recommended semester is required.');
    else if (!isInt(course.semester) || +course.semester < 1 || +course.semester > 12)
      err(line, 'recommended_semester', 'Semester must be a whole number from 1 to 12.');

    if (!course.season) err(line, 'offering_season', 'Offering season is required.');
    else if (!SEASONS.includes(course.season)) err(line, 'offering_season', `"${get(r, 'season')}" is not valid. Use fall, spring or summer.`);

    parsed.push(course);
  }

  // Pass 2: prerequisites can point at existing courses or other rows in this file
  const known = new Set([...existingCodes, ...seen.keys()]);
  for (const c of parsed) {
    for (const p of c.prerequisites) {
      if (p === c.code) err(c.line, 'prerequisites', 'A course cannot be its own prerequisite.');
      else if (!known.has(p)) err(c.line, 'prerequisites', `Prerequisite ${p} is not in the catalogue or this file.`);
    }
  }

  result.rowErrors.sort((a, b) => a.line - b.line);
  if (result.rowErrors.length === 0) {
    result.courses = parsed.map(({ line, ...c }) => ({
      ...c, creditHours: +c.creditHours, semester: +c.semester,
    }));
    result.created = result.courses.filter((c) => !existingCodes.has(c.code)).length;
    result.updated = result.courses.length - result.created;
  }
  return result;
}