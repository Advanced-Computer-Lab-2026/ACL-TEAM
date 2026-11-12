const SEASONS = ['Winter', 'Spring', 'Summer'];
const MAX_PLANNING_TERMS = 60;

class GraduationPlanError extends Error {
  constructor(message, blockers = []) {
    super(message);
    this.name = 'GraduationPlanError';
    this.blockers = blockers;
  }
}

function termKey(term) {
  return `${term.academicYear}:${term.name}`;
}

function nextSeason(term) {
  const index = SEASONS.indexOf(term.name);
  if (index < 0) throw new GraduationPlanError(`Unknown term season: ${term.name}`);
  const yearStart = Number(String(term.academicYear).slice(0, 4));
  const nextIndex = (index + 1) % SEASONS.length;
  const nextYearStart = yearStart + (nextIndex === 0 ? 1 : 0);
  return {
    name: SEASONS[nextIndex],
    academicYear: `${nextYearStart}/${nextYearStart + 1}`,
  };
}

function inferCurrentTerm(now) {
  const month = now.getUTCMonth() + 1;
  const year = now.getUTCFullYear();
  const name = month >= 9 ? 'Winter' : month >= 2 && month <= 5 ? 'Spring' : 'Summer';
  const yearStart = name === 'Winter' || month >= 9 ? year : year - 1;
  return { name, academicYear: `${yearStart}/${yearStart + 1}` };
}

function futureTerms(calendarTerms, now = new Date(), count = MAX_PLANNING_TERMS) {
  const terms = [...calendarTerms].sort((a, b) => new Date(a.termStart) - new Date(b.termStart));
  const active = terms.filter((term) =>
    new Date(term.termStart) <= now && new Date(term.termEnd) >= now
  );
  const upcoming = terms.filter((term) => new Date(term.termStart) > now);
  const hasCalendar = terms.length > 0;
  const anchor = active.length
    ? active[active.length - 1]
    : upcoming.length
      ? upcoming[0]
      : inferCurrentTerm(now);
  const first = active.length || !upcoming.length || !hasCalendar
    ? nextSeason(anchor)
    : { name: anchor.name, academicYear: anchor.academicYear };
  const byKey = new Map(terms.map((term) => [termKey(term), term]));
  const result = [];
  let descriptor = first;
  for (let index = 0; index < count; index += 1) {
    result.push(byKey.get(termKey(descriptor)) || descriptor);
    descriptor = nextSeason(descriptor);
  }
  return result;
}

function unmetPrerequisites(course, completedCodes, currentCodes, scheduledTerms) {
  return (course.prerequisites || []).filter((code) =>
    !completedCodes.has(code) && !currentCodes.has(code) && !scheduledTerms.has(code)
  );
}

function buildGraduationPlan({
  remainingCourses,
  catalogCourses,
  completedCodes = [],
  currentCodes = [],
  exitExamSubstitution = null,
  terms,
  baseCreditHourLimit,
  approvedExtraHours = 0,
}) {
  if (!Number.isFinite(baseCreditHourLimit) || baseCreditHourLimit < 1) {
    throw new GraduationPlanError('A valid standard credit-hour limit is not configured for this student.');
  }

  const completed = new Set(completedCodes);
  const current = new Set(currentCodes);
  const substitutedCourse = exitExamSubstitution?.decision === 'Passed'
    ? exitExamSubstitution.courseCode
    : null;
  if (substitutedCourse) {
    completed.add(exitExamSubstitution.courseCode);
  }

  const coursesByCode = new Map(catalogCourses.map((course) => [course.code, course]));
  const planTerms = terms.map((term) => ({
    name: term.name,
    academicYear: term.academicYear,
    creditHourLimit: baseCreditHourLimit + (term.approvedExtraHours || approvedExtraHours || 0),
    approvedExtraHours: term.approvedExtraHours || approvedExtraHours || 0,
    creditHours: 0,
    courses: [],
  }));
  const scheduledTerms = new Map();
  const remaining = new Map(remainingCourses
    .filter((course) => course.code !== substitutedCourse)
    .map((course) => [course.code, course]));
  const conditionalPrerequisites = new Set();
  const currentDependentCodes = new Set();

  while (remaining.size) {
    const ready = [...remaining.values()]
      .map((course) => {
        const missing = unmetPrerequisites(course, completed, current, scheduledTerms);
        const prerequisiteIndices = (course.prerequisites || [])
          .filter((code) => scheduledTerms.has(code))
          .map((code) => scheduledTerms.get(code) + 1);
        return {
          course,
          missing,
          earliestTerm: prerequisiteIndices.length ? Math.max(...prerequisiteIndices) : 0,
        };
      })
      .filter(({ missing }) => missing.length === 0)
      .sort((a, b) =>
        (a.course.offeringSeason?.length || 0) - (b.course.offeringSeason?.length || 0)
        || b.course.creditHours - a.course.creditHours
        || a.course.code.localeCompare(b.course.code)
      );

    if (!ready.length) {
      const blockers = [...remaining.values()].map((course) => ({
        courseCode: course.code,
        missingPrerequisites: unmetPrerequisites(course, completed, current, scheduledTerms),
      }));
      throw new GraduationPlanError('Some remaining courses have unmet or cyclic prerequisites.', blockers);
    }

    let placed = false;
    for (const { course, earliestTerm } of ready) {
      const catalogCourse = coursesByCode.get(course.code);
      if (!catalogCourse) {
        throw new GraduationPlanError(`Course ${course.code} is missing from the course catalogue.`, [
          { courseCode: course.code, reason: 'Missing course catalogue entry' },
        ]);
      }
      const seasons = catalogCourse.offeringSeason?.length
        ? catalogCourse.offeringSeason
        : course.offeringSeason || [];
      if (!seasons.length) {
        throw new GraduationPlanError(`No offering season is configured for ${course.code}.`, [
          { courseCode: course.code, reason: 'No offering season configured' },
        ]);
      }
      if (course.creditHours > Math.max(...planTerms.map((term) => term.creditHourLimit))) {
        throw new GraduationPlanError(`${course.code} exceeds the student's approved term credit-hour limit.`, [
          { courseCode: course.code, creditHours: course.creditHours },
        ]);
      }

      const termIndex = planTerms.findIndex((term, index) =>
        index >= earliestTerm
        && seasons.includes(term.name)
        && term.creditHours + course.creditHours <= term.creditHourLimit
      );
      if (termIndex < 0) continue;

      const term = planTerms[termIndex];
      const conditional = (course.prerequisites || []).filter((code) => current.has(code));
      for (const code of conditional) {
        conditionalPrerequisites.add(code);
        currentDependentCodes.add(course.code);
      }
      term.courses.push({
        code: course.code,
        name: course.name,
        creditHours: course.creditHours,
        prerequisites: course.prerequisites || [],
        conditionalPrerequisites: conditional,
      });
      term.creditHours += course.creditHours;
      scheduledTerms.set(course.code, termIndex);
      remaining.delete(course.code);
      placed = true;
      break;
    }

    if (!placed) {
      const course = ready[0].course;
      const catalogSeasons = coursesByCode.get(course.code)?.offeringSeason;
      const seasons = catalogSeasons?.length ? catalogSeasons : course.offeringSeason || [];
      throw new GraduationPlanError(`No available term can accommodate ${course.code} within its season and credit-hour limit.`, [
        { courseCode: course.code, offeringSeasons: seasons, creditHours: course.creditHours },
      ]);
    }
  }

  const usedTerms = planTerms.filter((term) => term.courses.length);
  const assumptions = [];
  if (conditionalPrerequisites.size) {
    assumptions.push(`Assumes current courses ${[...conditionalPrerequisites].sort().join(', ')} are passed before the planned terms that depend on them.`);
  }
  if (currentDependentCodes.size) {
    assumptions.push(`Courses depending on current registrations are scheduled after the current term.`);
  }

  return {
    terms: usedTerms,
    assumptions,
    exitExamSubstitution: exitExamSubstitution || { courseCode: null, decision: null },
    totalCreditHours: usedTerms.reduce((sum, term) => sum + term.creditHours, 0),
    remainingCourseCount: usedTerms.reduce((sum, term) => sum + term.courses.length, 0),
  };
}

module.exports = {
  GraduationPlanError,
  buildGraduationPlan,
  futureTerms,
};
