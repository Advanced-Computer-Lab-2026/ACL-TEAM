const ROLES = require('./roles');

// The supplied German grading scale: lower is better; only F is a failing grade.
const GRADE_POINTS = Object.freeze({
  'A+': 0.7, A: 1.0, 'A-': 1.3,
  'B+': 1.7, B: 2.0, 'B-': 2.3,
  'C+': 2.7, C: 3.0, 'C-': 3.3,
  'D+': 3.7, D: 4.0, F: 5.0,
});
const MIN_GPA = 0.7;
const MAX_GPA = 5.0;
const ADVISING_GPA = 3.7;
const isStudentRole = (role) => [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT].includes(role);
const validGpa = (gpa) => Number.isFinite(gpa) && gpa >= MIN_GPA && gpa <= MAX_GPA;

function classifyGpa(gpa) {
  if (!validGpa(gpa)) throw new RangeError('GPA must be between 0.7 and 5.0');
  return gpa >= ADVISING_GPA
    ? { role: ROLES.ADVISING_STUDENT, academicStanding: 'Probation' }
    : { role: ROLES.NORMAL_STUDENT, academicStanding: 'Good Academic Standing' };
}

function numericGrade(grade) {
  if (grade == null || String(grade).trim() === '') return null;
  const value = String(grade).trim().toUpperCase();
  if (Object.hasOwn(GRADE_POINTS, value)) return GRADE_POINTS[value];
  const number = Number(value);
  return Object.values(GRADE_POINTS).includes(number) ? number : null;
}

const validGrade = (grade) => grade == null || grade === '' || numericGrade(grade) !== null;

module.exports = { GRADE_POINTS, MIN_GPA, MAX_GPA, ADVISING_GPA, isStudentRole, validGpa, classifyGpa, numericGrade, validGrade };
