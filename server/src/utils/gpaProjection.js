const { GRADE_POINTS, ADVISING_GPA, numericGrade } = require('../constants/grading');
const { calculateGpa } = require('./calculateGpa');

// Probation early-warning and recovery planner.
// Projects a student's cumulative GPA from the grades they expect in the courses they are taking
// now, using the same calculation as the recorded GPA (a later pass replaces an earlier F).
// German scale: lower is better, and a GPA of 3.7 or above is probation.

// Letter grades from the worst to the best.
const GRADES_WORST_FIRST = Object.keys(GRADE_POINTS).sort((a, b) => GRADE_POINTS[b] - GRADE_POINTS[a]);
const WORST_PASSING = GRADES_WORST_FIRST.find((grade) => GRADE_POINTS[grade] < 5);

const id = (value) => String(value?._id || value || '');
const standingOf = (gpa) => (gpa == null ? null : gpa >= ADVISING_GPA ? 'Probation' : 'Good Academic Standing');
const isLetterGrade = (grade) => typeof grade === 'string' && Object.hasOwn(GRADE_POINTS, grade.trim().toUpperCase());

// Courses the student is taking now: registered, no result yet, with credit hours that count.
function plannableRegistrations(registrations) {
  return registrations.filter((registration) => registration.status !== 'dropped'
    && !registration.academicResult
    && Number(registration.offering?.course?.creditHours) > 0);
}

function withExpectedGrades(registrations, expected) {
  return registrations.map((registration) => {
    const grade = expected.get(id(registration));
    if (!grade) return registration;
    return { ...registration, grade, academicResult: numericGrade(grade) < 5 ? 'passed' : 'failed' };
  });
}

// registrations: the student's registrations with offering.course and term populated.
// expectedGrades: [{ registrationId, grade }] for courses being taken now. Others are ignored.
function projectGpa(registrations, expectedGrades = []) {
  const plannable = plannableRegistrations(registrations);
  const plannableIds = new Set(plannable.map(id));
  const expected = new Map();
  for (const entry of expectedGrades || []) {
    const key = id(entry?.registrationId);
    if (plannableIds.has(key) && isLetterGrade(entry.grade)) expected.set(key, entry.grade.trim().toUpperCase());
  }

  const current = calculateGpa(registrations);
  const projected = calculateGpa(withExpectedGrades(registrations, expected));
  const remaining = plannable.filter((registration) => !expected.has(id(registration)));

  // The worst grade that, earned in every course without an expected grade yet, still keeps
  // (or brings) the cumulative GPA below the probation line.
  let target = null;
  if (remaining.length) {
    const gpaWith = (grade) => {
      const all = new Map(expected);
      for (const registration of remaining) all.set(id(registration), grade);
      return calculateGpa(withExpectedGrades(registrations, all)).gpa;
    };
    const safe = GRADES_WORST_FIRST.find((grade) => gpaWith(grade) < ADVISING_GPA);
    const best = GRADES_WORST_FIRST[GRADES_WORST_FIRST.length - 1];
    const size = {
      courses: remaining.length,
      creditHours: remaining.reduce((sum, registration) => sum + Number(registration.offering.course.creditHours), 0),
    };
    if (!safe) {
      target = { achievable: false, alwaysSafe: false, grade: null, points: null, bestGpa: gpaWith(best), ...size };
    } else {
      // When even an F would keep the GPA under the line, any passing grade is enough.
      const alwaysSafe = GRADE_POINTS[safe] >= 5;
      const grade = alwaysSafe ? WORST_PASSING : safe;
      target = { achievable: true, alwaysSafe, grade, points: GRADE_POINTS[grade], gpa: gpaWith(grade), ...size };
    }
  }

  const margin = projected.gpa == null ? null : Math.round((ADVISING_GPA - projected.gpa) * 10) / 10;
  return {
    probationLine: ADVISING_GPA,
    current: { gpa: current.gpa, creditHours: current.totalCredits, standing: standingOf(current.gpa) },
    projected: { gpa: projected.gpa, creditHours: projected.totalCredits, standing: standingOf(projected.gpa), margin },
    crossesLine: standingOf(current.gpa) !== standingOf(projected.gpa) && current.gpa != null && projected.gpa != null,
    target,
    courses: plannable.map((registration) => {
      const course = registration.offering.course;
      return {
        registrationId: id(registration),
        code: course.code,
        name: course.name,
        creditHours: Number(course.creditHours),
        term: registration.term?.name ? `${registration.term.name} ${registration.term.academicYear || ''}`.trim() : null,
        expectedGrade: expected.get(id(registration)) || null,
      };
    }).sort((a, b) => a.code.localeCompare(b.code)),
    expectedGrades: [...expected].map(([registrationId, grade]) => ({ registrationId, grade })),
  };
}

// How close a GPA is to the probation line. band: how far either side still counts as close.
function nearLine(gpa, band = 0.5) {
  if (gpa == null || !Number.isFinite(Number(gpa))) return null;
  const distance = Math.round(Math.abs(Number(gpa) - ADVISING_GPA) * 10) / 10;
  if (distance > band) return null;
  return { distance, side: Number(gpa) >= ADVISING_GPA ? 'On probation' : 'At risk' };
}

module.exports = { projectGpa, plannableRegistrations, nearLine, standingOf, isLetterGrade, GRADES: [...GRADES_WORST_FIRST].reverse() };
