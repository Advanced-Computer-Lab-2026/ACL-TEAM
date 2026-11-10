function isActiveRegistration(registration, now) {
  const term = registration.term;
  return registration.status === 'registered'
    && !registration.academicResult
    && term?.termStart
    && term?.termEnd
    && new Date(term.termStart) <= now
    && new Date(term.termEnd) >= now;
}

function mandatoryCourseCandidates(courses, registrations, now = new Date(), approvedRemovalCodes = []) {
  const passedCodes = new Set(registrations
    .filter((record) => record.academicResult === 'passed')
    .map((record) => record.offering?.course?.code)
    .filter(Boolean));
  const currentCodes = new Set(registrations
    .filter((record) => isActiveRegistration(record, now))
    .map((record) => record.offering?.course?.code)
    .filter(Boolean));
  const removedCodes = new Set(registrations
    .filter((record) => record.removalApproval?.approved)
    .map((record) => record.offering?.course?.code)
    .filter(Boolean));
  for (const code of approvedRemovalCodes) removedCodes.add(code);
  const latestUnresolved = new Map();

  for (const record of registrations) {
    const course = record.offering?.course;
    if (!course?.code || !['failed', 'unattended'].includes(record.academicResult)) continue;
    const timestamp = new Date(
      record.term?.termStart || record.updatedAt || record.createdAt || 0
    ).getTime();
    const previous = latestUnresolved.get(course.code);
    if (!previous || timestamp >= previous.timestamp) {
      latestUnresolved.set(course.code, { record, timestamp });
    }
  }

  const catalogCourses = courses.filter((course) => course.type !== 'elective');
  const coursesByCode = new Map(catalogCourses.map((course) => [course.code, course]));
  for (const { record } of latestUnresolved.values()) {
    const course = record.offering.course;
    if (!coursesByCode.has(course.code)) coursesByCode.set(course.code, course);
  }

  return [...coursesByCode.values()]
    .filter((course) => !passedCodes.has(course.code)
      && !currentCodes.has(course.code)
      && !removedCodes.has(course.code))
    .map((course) => {
      const record = latestUnresolved.get(course.code)?.record;
      return {
        code: course.code,
        name: course.name,
        status: record?.academicResult || 'not attempted',
        grade: record?.grade || null,
        creditHours: course.creditHours,
        term: record?.term
          ? `${record.term.name || ''} ${record.term.academicYear || ''}`.trim()
          : null,
      };
    })
    .sort((left, right) => left.code.localeCompare(right.code));
}

module.exports = { mandatoryCourseCandidates };
