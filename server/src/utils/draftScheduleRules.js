// Rules for building an advising student's draft schedule (reqs 63, 70, 71).
// Pure functions: the controller loads the data and these decide what may be chosen.

const DAY_MS = 24 * 60 * 60 * 1000;

const semesterOf = (course, major) => Number(course.recommendedSemesterByMajor?.[major] ?? course.recommendedSemester);

// The term being advised: the one whose advising deadline comes next, or the latest term
// when every deadline has passed. Same idea as the preferences advising window.
function pickAdvisingTerm(terms, now = new Date()) {
  if (!terms.length) return null;
  const open = terms
    .filter((term) => term.advisingDeadline && new Date(term.advisingDeadline).getTime() >= now.getTime() - DAY_MS)
    .sort((a, b) => new Date(a.advisingDeadline) - new Date(b.advisingDeadline));
  if (open.length) return open[0];
  return [...terms].sort((a, b) => new Date(b.termStart) - new Date(a.termStart))[0];
}

// A course can be scheduled in the term only through a published offering, and only in
// the seasons the catalogue lists for it.
function offeredInTerm(course, term, offeringByCourse) {
  const offering = offeringByCourse.get(String(course._id));
  if (!offering || !offering.published) return null;
  if (course.offeringSeason?.length && !course.offeringSeason.includes(term.name)) return null;
  return offering;
}

// Req 63 / 61 - failed and unattended courses stay mandatory unless a removal was approved.
// `candidates` is the output of mandatoryCourseCandidates().
function mandatoryCourseList(candidates, courseByCode, term, offeringByCourse) {
  return candidates
    .filter((candidate) => ['failed', 'unattended'].includes(candidate.status))
    .map((candidate) => {
      const course = courseByCode.get(candidate.code);
      const offering = course && term ? offeredInTerm(course, term, offeringByCourse) : null;
      return { ...candidate, category: course?.type || 'core', offeredInTerm: Boolean(offering) };
    });
}

// Req 70 - other courses the student may take in the term. Completed courses, courses being
// taken now, courses with unmet prerequisites, courses not offered in the term's season and
// courses beyond the student's semester progression are left out. Mandatory courses are
// listed separately, so they are left out here too.
function eligibleOtherCourses({ student, courses, registrations, term, offeringByCourse, mandatoryCodes, now = new Date() }) {
  if (!term) return [];
  const passed = new Set();
  const current = new Set();
  for (const registration of registrations) {
    const code = registration.offering?.course?.code;
    if (!code) continue;
    if (registration.academicResult === 'passed') passed.add(code);
    const regTerm = registration.term;
    if (!registration.academicResult && registration.status !== 'dropped' && regTerm?.termStart && regTerm?.termEnd
      && new Date(regTerm.termStart) <= now && new Date(regTerm.termEnd) >= now) {
      current.add(code);
    }
  }
  const semester = Number(student.currentSemester || 0);

  return courses
    .filter((course) => !passed.has(course.code) && !current.has(course.code) && !mandatoryCodes.has(course.code))
    .filter((course) => (course.prerequisites || []).every((code) => passed.has(code)))
    .map((course) => ({ course, offering: offeredInTerm(course, term, offeringByCourse) }))
    .filter(({ offering }) => offering)
    .filter(({ course, offering }) => {
      const groups = (offering.eligibleGroups || []).filter((group) => group.major === student.major);
      if (groups.length) return groups.some((group) => group.semester <= semester);
      const recommended = semesterOf(course, student.major);
      return Number.isFinite(recommended) && recommended <= semester;
    })
    .map(({ course, offering }) => ({
      code: course.code,
      name: course.name,
      category: course.type,
      creditHours: course.creditHours,
      recommendedSemester: semesterOf(course, student.major) || null,
      prerequisites: course.prerequisites || [],
      offeringId: offering._id,
    }))
    .sort((a, b) => (a.recommendedSemester || 99) - (b.recommendedSemester || 99) || a.code.localeCompare(b.code));
}

// Credit hours used by the draft. Mandatory courses consume the allowance first; anything above
// the allowance must be covered by approved extra hours. The bachelor project is not counted:
// it follows the extra-hours flow on its own (req 60).
function creditHourSummary(draftCourses, allowance, approvedExtraHours = 0) {
  const mandatoryHours = draftCourses.filter((course) => course.mandatory).reduce((sum, c) => sum + c.creditHours, 0);
  const selected = draftCourses.reduce((sum, course) => sum + course.creditHours, 0);
  const limit = allowance == null ? null : allowance + approvedExtraHours;
  return {
    allowance,
    approvedExtraHours,
    limit,
    mandatoryHours,
    selected,
    extraHoursUsed: allowance == null ? 0 : Math.max(0, selected - allowance),
    remaining: limit == null ? null : limit - selected,
  };
}

module.exports = { pickAdvisingTerm, offeredInTerm, mandatoryCourseList, eligibleOtherCourses, creditHourSummary };
