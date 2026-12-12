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
  // Optional: { courseCode: index of the first term the course may be placed in }.
  // The graduation roadmap uses it to ask "what if this course is failed and retaken later".
  notBeforeTerm = {},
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
          earliestTerm: Math.max(0, Number(notBeforeTerm[course.code]) || 0, ...prerequisiteIndices),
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
        offeringSeasons: seasons,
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
    unassignedCourses: [],
    assumptions,
    exitExamSubstitution: exitExamSubstitution || { courseCode: null, decision: null },
    totalCreditHours: usedTerms.reduce((sum, term) => sum + term.creditHours, 0),
    remainingCourseCount: usedTerms.reduce((sum, term) => sum + term.courses.length, 0),
  };
}

function buildPlanWithUnassignedFailedCourse(options) {
  try {
    return buildGraduationPlan(options);
  } catch (error) {
    const failedCourses = options.failedCourses || [];
    if (!(error instanceof GraduationPlanError) || failedCourses.length !== 1
      || !error.blockers.some((blocker) => blocker.courseCode === failedCourses[0].code)) {
      throw error;
    }

    const failedCourse = failedCourses[0];
    const fallback = buildGraduationPlan({
      ...options,
      remainingCourses: options.remainingCourses.filter((course) => course.code !== failedCourse.code),
      completedCodes: [...options.completedCodes, failedCourse.code],
    });
    const termIndices = new Map(options.terms.map((term, index) => [termKey(term), index]));
    const lastScheduledIndex = Math.max(
      -1,
      ...fallback.terms.map((term) => termIndices.get(termKey(term)) ?? -1)
    );
    const editableTerms = options.terms.slice(lastScheduledIndex + 1, lastScheduledIndex + 4)
      .map((term) => ({
        name: term.name,
        academicYear: term.academicYear,
        creditHourLimit: options.baseCreditHourLimit + (term.approvedExtraHours || 0),
        approvedExtraHours: term.approvedExtraHours || 0,
        creditHours: 0,
        courses: [],
      }));
    const failedPlanCourse = options.remainingCourses.find((course) => course.code === failedCourse.code);
    const catalogCourse = options.catalogCourses.find((course) => course.code === failedCourse.code);
    fallback.terms.push(...editableTerms);
    fallback.remainingCourseCount += 1;
    fallback.unassignedCourses = [{
      code: failedCourse.code,
      name: failedCourse.name,
      reason: error.message,
      creditHours: failedPlanCourse.creditHours ?? catalogCourse?.creditHours,
      prerequisites: catalogCourse?.prerequisites || failedPlanCourse.prerequisites || [],
      offeringSeasons: catalogCourse?.offeringSeason || failedPlanCourse.offeringSeason || [],
    }];
    fallback.assumptions = [
      ...fallback.assumptions,
      `The failed course ${failedCourse.code} is unassigned pending an approved exit-exam request.`,
    ];
    return fallback;
  }
}

function reassignGraduationPlan({ plan, assignments, catalogCourses }) {
  if (!Array.isArray(assignments)) {
    throw new GraduationPlanError('Course assignments must be provided as a list.');
  }

  const terms = (plan.terms || []).map((term) => ({ ...term, courses: [] }));
  const termIndices = new Map(terms.map((term, index) => [termKey(term), index]));
  const approvedExitExamCode = plan.exitExamSubstitution?.decision === 'Approved'
    ? plan.exitExamSubstitution.courseCode
    : null;
  const preservedExitExamCourses = (plan.unassignedCourses || []).filter((course) => (
    course.code === approvedExitExamCode
  ));
  const existingCourses = [
    ...(plan.terms || []).flatMap((term) => term.courses || []),
    ...(plan.unassignedCourses || []).filter((course) => course.code !== approvedExitExamCode),
  ];
  const coursesByCode = new Map(existingCourses.map((course) => [course.code, course]));
  if (coursesByCode.size !== existingCourses.length) {
    throw new GraduationPlanError('Each planned course must have exactly one term assignment.');
  }

  const catalogByCode = new Map(catalogCourses.map((course) => [course.code, course]));
  const assignmentByCode = new Map();
  for (const assignment of assignments) {
    const courseCode = typeof assignment?.courseCode === 'string' ? assignment.courseCode.trim() : '';
    const key = typeof assignment?.termKey === 'string' ? assignment.termKey : '';
    if (!coursesByCode.has(courseCode) || assignmentByCode.has(courseCode)) {
      throw new GraduationPlanError('Assignments must refer to each existing planned course exactly once.');
    }
    // Req 106: an empty term leaves the course unassigned, so an unfinished draft can be saved.
    if (key && !termIndices.has(key)) {
      throw new GraduationPlanError(`Choose a valid planned term for ${courseCode}.`);
    }
    assignmentByCode.set(courseCode, key ? termIndices.get(key) : undefined);
  }

  const leftUnassigned = [];
  for (const course of existingCourses) {
    const termIndex = assignmentByCode.get(course.code);
    if (termIndex === undefined) {
      leftUnassigned.push({ ...course, reason: course.reason || '' });
      continue;
    }
    const catalogCourse = catalogByCode.get(course.code);
    if (!catalogCourse) {
      throw new GraduationPlanError(`${course.code} is no longer available in the course catalogue.`);
    }
    const seasons = catalogCourse.offeringSeason?.length
      ? catalogCourse.offeringSeason
      : course.offeringSeasons || [];
    if (!seasons.includes(terms[termIndex].name)) {
      throw new GraduationPlanError(`${course.code} is not offered in ${terms[termIndex].name}.`);
    }
    terms[termIndex].courses.push({
      ...course,
      name: course.name || catalogCourse.name,
      creditHours: course.creditHours ?? catalogCourse.creditHours,
      prerequisites: catalogCourse.prerequisites || course.prerequisites || [],
      offeringSeasons: seasons,
    });
  }

  for (const course of existingCourses) {
    const courseTerm = assignmentByCode.get(course.code);
    const prerequisites = catalogByCode.get(course.code)?.prerequisites || course.prerequisites || [];
    if (courseTerm === undefined) continue;
    for (const prerequisite of prerequisites) {
      if (assignmentByCode.get(prerequisite) !== undefined && assignmentByCode.get(prerequisite) >= courseTerm) {
        throw new GraduationPlanError(
          `${course.code} must be scheduled after its prerequisite ${prerequisite}.`
        );
      }
    }
  }

  for (const term of terms) {
    term.creditHours = term.courses.reduce((total, course) => total + course.creditHours, 0);
    if (term.creditHours > term.creditHourLimit) {
      throw new GraduationPlanError(
        `${term.name} ${term.academicYear} exceeds its ${term.creditHourLimit}-credit limit.`
      );
    }
  }

  return {
    ...plan,
    terms,
    unassignedCourses: [...preservedExitExamCourses, ...leftUnassigned],
    totalCreditHours: terms.reduce((total, term) => total + term.creditHours, 0),
    remainingCourseCount: existingCourses.length + preservedExitExamCourses.length,
    assumptions: (plan.assumptions || []).filter((assumption) => !existingCourses.some((course) => (
      assignmentByCode.get(course.code) !== undefined
      && assumption.startsWith(`The failed course ${course.code} is unassigned pending an approved exit-exam request.`)
    ))),
  };
}

module.exports = {
  GraduationPlanError,
  buildGraduationPlan,
  buildPlanWithUnassignedFailedCourse,
  futureTerms,
  reassignGraduationPlan,
};
