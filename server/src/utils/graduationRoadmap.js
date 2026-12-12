const { buildGraduationPlan, GraduationPlanError } = require('../services/graduationPlanService');

// Graduation roadmap with delay impact.
// Turns a student's required courses into a prerequisite map (passed, in progress, failed or
// remaining), works out the earliest term the student can graduate in, and for each course how
// many terms later that becomes if the course is failed and has to be retaken.
// Pure functions: the controller loads the history, the catalogue and the academic calendar.

const semesterOf = (course, major) => Number(course.recommendedSemesterByMajor?.[major] ?? course.recommendedSemester) || null;
const termLabel = (term) => (term ? `${term.name} ${term.academicYear}` : null);
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

// Index in `terms` of the last term the plan uses, or -1 when nothing is left to plan.
function lastTermIndex(plan, terms) {
  const used = new Set(plan.terms.map((term) => `${term.academicYear}:${term.name}`));
  let last = -1;
  terms.forEach((term, index) => { if (used.has(`${term.academicYear}:${term.name}`)) last = index; });
  return last;
}

// Terms between two graduation points. Summer terms are skipped unless graduation lands in one,
// so a course that moves from Winter to the following Winter counts as two terms, not three.
function termsBetween(terms, from, to) {
  let count = 0;
  for (let index = from + 1; index <= to; index += 1) {
    if (terms[index].name !== 'Summer' || index === to) count += 1;
  }
  return count;
}

function buildRoadmap({ student, catalogCourses = [], history, terms = [], baseCreditHourLimit }) {
  const required = catalogCourses.filter((course) => course.type !== 'elective');
  const requiredCodes = new Set(required.map((course) => course.code));
  const passed = new Set((history.completedCourses || []).map((course) => course.code));
  const current = new Set((history.currentCourses || []).map((course) => course.code));
  const failed = new Set((history.failedCourses || []).map((course) => course.code));
  const remainingCodes = new Set((history.remainingCourses || []).map((course) => course.code));
  // Required courses that are neither done, in progress nor outstanding were waived
  // (an approved removal or a passed exit exam).
  const waived = new Set(required.map((course) => course.code)
    .filter((code) => !passed.has(code) && !current.has(code) && !remainingCodes.has(code)));

  const statusOf = (code) => (passed.has(code) ? 'passed' : current.has(code) ? 'current'
    : waived.has(code) ? 'waived' : failed.has(code) ? 'failed' : 'remaining');

  // Prerequisites outside the student's required courses cannot be planned here; they are
  // treated as satisfied and reported as an assumption.
  const outside = new Set();
  for (const course of required) {
    for (const code of course.prerequisites || []) if (!requiredCodes.has(code)) outside.add(code);
  }
  const completedCodes = [...passed, ...waived, ...outside];
  const remainingCourses = required.filter((course) => remainingCodes.has(course.code)).map((course) => ({
    code: course.code, name: course.name, creditHours: course.creditHours,
    prerequisites: course.prerequisites || [], offeringSeason: course.offeringSeason || [],
  }));

  const plan = (options = {}) => buildGraduationPlan({
    remainingCourses: options.remainingCourses || remainingCourses,
    catalogCourses: required,
    completedCodes,
    currentCodes: options.currentCodes || [...current],
    terms,
    baseCreditHourLimit,
    notBeforeTerm: options.notBeforeTerm || {},
  });

  let baseline = null;
  let planError = null;
  try {
    baseline = plan();
  } catch (error) {
    if (!(error instanceof GraduationPlanError)) throw error;
    planError = error.message;
  }
  const baseLast = baseline ? lastTermIndex(baseline, terms) : -1;
  const plannedIndex = new Map();
  if (baseline) {
    const indexByKey = new Map(terms.map((term, index) => [`${term.academicYear}:${term.name}`, index]));
    for (const term of baseline.terms) {
      for (const course of term.courses) plannedIndex.set(course.code, indexByKey.get(`${term.academicYear}:${term.name}`));
    }
  }

  // Courses that directly or indirectly need each course.
  const dependents = new Map(required.map((course) => [course.code, new Set()]));
  for (const course of required) {
    for (const code of course.prerequisites || []) if (dependents.has(code)) dependents.get(code).add(course.code);
  }
  const allDependents = (code) => {
    const seen = new Set();
    const stack = [...(dependents.get(code) || [])];
    while (stack.length) {
      const next = stack.pop();
      if (seen.has(next)) continue;
      seen.add(next);
      stack.push(...(dependents.get(next) || []));
    }
    return seen;
  };

  function impactOf(course, status) {
    if (status === 'passed') return { delayTerms: 0, newGraduation: null, message: 'Already passed. It no longer affects your graduation term.' };
    if (status === 'waived') return { delayTerms: 0, newGraduation: null, message: 'Not required any more (approved removal or exit exam).' };
    if (!baseline) return { delayTerms: null, newGraduation: null, message: 'The delay cannot be worked out until the plan problem above is fixed.' };
    let what;
    try {
      if (status === 'current') {
        // Failing a course being taken now puts it back among the remaining courses.
        what = plan({
          remainingCourses: [...remainingCourses, { code: course.code, name: course.name, creditHours: course.creditHours,
            prerequisites: course.prerequisites || [], offeringSeason: course.offeringSeason || [] }],
          currentCodes: [...current].filter((code) => code !== course.code),
        });
      } else {
        // Failing it in the term it is planned for means retaking it in a later term.
        what = plan({ notBeforeTerm: { [course.code]: (plannedIndex.get(course.code) ?? 0) + 1 } });
      }
    } catch (error) {
      if (!(error instanceof GraduationPlanError)) throw error;
      return { delayTerms: null, newGraduation: null, message: 'Failing this course leaves no term it can be retaken in within the planning horizon.' };
    }
    const last = lastTermIndex(what, terms);
    const delayTerms = last > baseLast ? termsBetween(terms, Math.max(baseLast, -1), last) : 0;
    const newGraduation = termLabel(terms[last]);
    return {
      delayTerms,
      newGraduation,
      message: delayTerms
        ? `Failing this delays graduation by ${plural(delayTerms, 'term')}, to ${newGraduation}.`
        : 'Failing this does not delay graduation: it can be retaken without moving the last term.',
    };
  }

  const courses = required.map((course) => {
    const status = statusOf(course.code);
    const unlocks = allDependents(course.code);
    return {
      code: course.code,
      name: course.name,
      creditHours: course.creditHours,
      semester: semesterOf(course, student?.major),
      status,
      prerequisites: (course.prerequisites || []).filter((code) => requiredCodes.has(code)),
      dependents: [...(dependents.get(course.code) || [])].sort(),
      unlocksCount: unlocks.size,
      plannedTerm: plannedIndex.has(course.code) ? termLabel(terms[plannedIndex.get(course.code)]) : null,
      impact: impactOf(course, status),
    };
  }).sort((a, b) => (a.semester || 99) - (b.semester || 99) || a.code.localeCompare(b.code));

  const count = (status) => courses.filter((course) => course.status === status).length;
  const outstanding = count('remaining') + count('failed');
  const assumptions = [...(baseline?.assumptions || [])];
  assumptions.push(`Assumes up to ${baseCreditHourLimit} credit hours each term and that every planned course is passed first time.`);
  assumptions.push('Courses are placed by the same planner as the graduation plan; an advisor may arrange them differently.');
  if (outside.size) assumptions.push(`Prerequisites outside the required courses are treated as met: ${[...outside].sort().join(', ')}.`);

  let graduation;
  if (planError) graduation = { known: false, term: null, termsRemaining: null, message: planError };
  else if (baseLast >= 0) {
    graduation = { known: true, term: termLabel(terms[baseLast]), termsRemaining: termsBetween(terms, -1, baseLast),
      message: `Earliest graduation this plan reaches: ${termLabel(terms[baseLast])}.` };
  } else if (current.size) {
    graduation = { known: true, term: null, termsRemaining: 0, message: 'You graduate once the courses you are taking now are passed.' };
  } else {
    graduation = { known: true, term: null, termsRemaining: 0, message: 'All required courses are completed.' };
  }

  const critical = courses.filter((course) => course.impact.delayTerms > 0)
    .sort((a, b) => b.impact.delayTerms - a.impact.delayTerms || a.code.localeCompare(b.code));
  return {
    graduation,
    summary: {
      total: courses.length, passed: count('passed'), current: count('current'), failed: count('failed'),
      remaining: count('remaining'), waived: count('waived'), outstanding,
      criticalCourses: critical.length,
      worstDelay: critical.length ? critical[0].impact.delayTerms : 0,
    },
    semesters: [...new Set(courses.map((course) => course.semester))].sort((a, b) => (a || 99) - (b || 99)),
    courses,
    assumptions,
  };
}

module.exports = { buildRoadmap, termsBetween, lastTermIndex };
