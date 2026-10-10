const { calculateGpa } = require('../src/utils/calculateGpa');
const { classifyGpa } = require('../src/constants/grading');

const registration = (grade, creditHours = 3, academicResult = 'passed', extra = {}) => ({
  academicResult,
  grade,
  offering: { course: { code: 'CSEN 101', creditHours } },
  ...extra,
});

it('uses the German grades and credit weights, including both scale endpoints', () => {
  const result = calculateGpa([
    registration('A+', 6),
    registration('B', 3),
    registration('F', 3, 'failed'),
  ]);

  expect(result).toEqual({ gpa: 2.1, totalCredits: 12, gradedCourses: 3 });
});

it('accepts numeric grades from the same German scale as the transcript', () => {
  expect(calculateGpa([
    registration('1.3', 4),
    registration('3.7', 2),
  ])).toEqual({ gpa: 2.1, totalCredits: 6, gradedCourses: 2 });
});

it('excludes current registrations and completed courses without recorded grades', () => {
  expect(calculateGpa([
    registration('A', 4),
    registration('F', 6, null),
    registration('F', 6, undefined, { academicResult: undefined }),
    registration(undefined, 6),
    registration(null, 6, 'failed'),
    registration('', 6, 'unattended'),
    registration('   ', 6),
  ])).toEqual({ gpa: 1, totalCredits: 4, gradedCourses: 1 });
});

it('returns no calculated GPA when no grades contribute', () => {
  expect(calculateGpa([])).toEqual({ gpa: null, totalCredits: 0, gradedCourses: 0 });
  expect(calculateGpa([
    registration(null),
    registration(undefined, 3, 'unattended'),
    registration('F', 3, null),
  ])).toEqual({ gpa: null, totalCredits: 0, gradedCourses: 0 });
});

it('rounds the final weighted GPA to one decimal before classification', () => {
  const result = calculateGpa([
    registration('C-', 101),
    registration('D+', 100),
  ]);

  expect(result.gpa).toBe(3.5);
  expect(classifyGpa(result.gpa).role).toBe('Advising Student');
  expect(classifyGpa(calculateGpa([
    registration('C-', 3),
    registration('D+', 3),
  ]).gpa).role).toBe('Advising Student');
});

it('rounds a weighted average up at the half-tenth and down below it', () => {
  expect(calculateGpa([
    registration('B-', 1),
    registration('C-', 3),
  ]).gpa).toBe(3.1); // (2.3 + 3 * 3.3) / 4 = 3.05
  expect(calculateGpa([
    registration('B', 6),
    registration('C+', 1),
  ]).gpa).toBe(2.1);
  expect(calculateGpa([
    registration('C-', 3),
    registration('D+', 1),
  ]).gpa).toBe(3.4);
});

it('includes recorded failed attempts even when removal from course requirements was approved', () => {
  expect(calculateGpa([
    registration('F', 3, 'failed', { removalApproval: { approved: true } }),
    registration('A', 3),
  ])).toEqual({ gpa: 3, totalCredits: 6, gradedCourses: 2 });
});

it('includes every recorded graded attempt and completed outcomes on dropped registrations', () => {
  expect(calculateGpa([
    registration('F', 3, 'failed', { status: 'dropped' }),
    registration('A', 3),
  ])).toEqual({ gpa: 3, totalCredits: 6, gradedCourses: 2 });
});

it('includes a recorded F for unattended courses without inventing grades for missing results', () => {
  expect(calculateGpa([
    registration('F', 3, 'unattended'),
    registration(null, 3, 'unattended'),
  ])).toEqual({ gpa: 5, totalCredits: 3, gradedCourses: 1 });
});

it('replaces a failed attempt with a later passing reassessment for the same course', () => {
  const failed = registration('F', 3, 'failed', { term: { termStart: '2023-09-01' } });
  const passed = registration('D+', 3, 'passed', { term: { termStart: '2024-02-01' } });
  const otherCourse = registration('B', 3, 'passed', {
    term: { termStart: '2023-09-01' },
    offering: { course: { code: 'MATH 103', creditHours: 3 } },
  });

  // Chronology comes from the academic terms even if query results are unordered.
  expect(calculateGpa([passed, otherCourse, failed]))
    .toEqual({ gpa: 2.9, totalCredits: 6, gradedCourses: 2 });
});

it('keeps a later failure and an unresolved failure for a different course in GPA', () => {
  const earlierPass = registration('A', 3, 'passed', { term: { termStart: '2023-09-01' } });
  const laterFailure = registration('F', 3, 'failed', { term: { termStart: '2024-02-01' } });
  const otherFailure = registration('F', 3, 'failed', {
    term: { termStart: '2023-09-01' },
    offering: { course: { code: 'MATH 103', creditHours: 3 } },
  });

  expect(calculateGpa([laterFailure, otherFailure, earlierPass]))
    .toEqual({ gpa: 3.7, totalCredits: 9, gradedCourses: 3 });
});

it('keeps failures when academic chronology is missing or two attempts are in the same term', () => {
  const failed = registration('F', 3, 'failed', { term: { termStart: '2023-09-01' } });
  const sameTermPass = registration('A', 3, 'passed', { term: { termStart: '2023-09-01' } });
  expect(calculateGpa([failed, sameTermPass]))
    .toEqual({ gpa: 3, totalCredits: 6, gradedCourses: 2 });
  expect(calculateGpa([registration('F', 3, 'failed'), registration('A', 3)]))
    .toEqual({ gpa: 3, totalCredits: 6, gradedCourses: 2 });
});

it.each(['E', '2.5', 'PASS'])('rejects unknown recorded grade %s', (grade) => {
  expect(() => calculateGpa([registration(grade)])).toThrow();
});

it.each([0, -3, NaN, Infinity, undefined, null])('rejects invalid credit hours %s for a graded course', (creditHours) => {
  const record = registration('A');
  record.offering.course.creditHours = creditHours;
  expect(() => calculateGpa([record])).toThrow();
});

it.each([
  { offering: null },
  { offering: { course: null } },
  { offering: {} },
])('rejects graded registrations whose course cannot be resolved', (extra) => {
  expect(() => calculateGpa([registration('A', 3, 'passed', extra)])).toThrow();
});

it.each([
  ['F', 'passed'],
  ['5.0', 'passed'],
  ['A', 'failed'],
  ['D', 'failed'],
  ['B', 'unattended'],
])('rejects grade %s inconsistent with the recorded %s outcome', (grade, outcome) => {
  expect(() => calculateGpa([registration(grade, 3, outcome)])).toThrow();
});
