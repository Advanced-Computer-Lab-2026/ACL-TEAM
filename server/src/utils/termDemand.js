// Term demand planner: for each course, the students who need it in a term against the seats
// its offering provides, plus half-empty groups that could be merged.
// Pure functions: the controller loads the term, catalogue, offerings, students and records.

const TYPES = ['Lecture', 'Tutorial', 'Lab'];
const REGULAR_SEASONS = ['Winter', 'Spring'];
const HALF = 0.5;

const id = (value) => String(value?._id || value || '');
const semesterOf = (course, major) => Number(course.recommendedSemesterByMajor?.[major] ?? course.recommendedSemester);
const yearOf = (term) => Number(String(term?.academicYear || '').slice(0, 4));
const sessionsNeeded = (course, type) => Math.max(1, Math.ceil(Number(course?.[`${type.toLowerCase()}Hours`] || 0) / 2));

// How many regular (Winter / Spring) terms the planned term lies after the reference term.
// Students are one semester further on for each of them. null: Summer or unknown, no cohort demand.
function semesterOffset(referenceTerm, term) {
  if (!term || !REGULAR_SEASONS.includes(term.name)) return null;
  if (!referenceTerm || id(referenceTerm) === id(term)) return 0;
  const refSeason = REGULAR_SEASONS.includes(referenceTerm.name) ? REGULAR_SEASONS.indexOf(referenceTerm.name) : 1;
  const offset = (yearOf(term) - yearOf(referenceTerm)) * 2 + (REGULAR_SEASONS.indexOf(term.name) - refSeason);
  return Number.isFinite(offset) ? offset : null;
}

// Seats a course really has: every student needs a seat in each session type, so the scarcest
// type sets the limit. A type that meets twice a week uses two slot seats per student.
function seatSummary(course, offering) {
  const slots = offering?.slots || [];
  const byType = [];
  for (const type of TYPES) {
    const ofType = slots.filter((slot) => slot.type === type);
    if (!ofType.length) continue;
    const needed = sessionsNeeded(course, type);
    const groups = new Set(ofType.map((slot) => slot.groupNumber)).size;
    const capacity = ofType.reduce((sum, slot) => sum + Number(slot.maxCapacity || 0), 0);
    const assigned = ofType.reduce((sum, slot) => sum + Number(slot.assignedCount || 0), 0);
    byType.push({ type, groups, seats: Math.floor(capacity / needed), assigned: Math.ceil(assigned / needed) });
  }
  if (!byType.length) return { seats: 0, bottleneck: null, byType };
  const bottleneck = byType.reduce((least, entry) => (entry.seats < least.seats ? entry : least), byType[0]);
  return { seats: bottleneck.seats, bottleneck: bottleneck.type, byType };
}

const nextGroup = (offering, type) => Math.max(0, ...(offering?.slots || [])
  .filter((slot) => slot.type === type).map((slot) => Number(slot.groupNumber) || 0)) + 1;

// Groups of one session type that have students, are at most half full and fit together in one of them.
// A merge is only suggested when the course would still seat everyone who needs it.
function mergeSuggestions(course, offering, need) {
  const suggestions = [];
  for (const type of TYPES) {
    const ofType = (offering?.slots || []).filter((slot) => slot.type === type);
    const groups = [...new Set(ofType.map((slot) => slot.groupNumber))].map((groupNumber) => {
      const sessions = ofType.filter((slot) => slot.groupNumber === groupNumber);
      return {
        groupNumber,
        capacity: Math.min(...sessions.map((slot) => Number(slot.maxCapacity || 0))),
        assigned: Math.max(...sessions.map((slot) => Number(slot.assignedCount || 0))),
      };
    }).filter((group) => group.capacity > 0);
    if (groups.length < 2) continue;
    const typeSeats = groups.reduce((sum, group) => sum + group.capacity, 0);
    // A group nobody is in yet is unused, not half empty: it is left alone.
    const halfEmpty = groups.filter((group) => group.assigned > 0 && group.assigned / group.capacity <= HALF)
      .sort((a, b) => a.assigned - b.assigned || a.groupNumber - b.groupNumber);
    if (halfEmpty.length < 2) continue;
    const [from, into] = halfEmpty;
    if (from.assigned + into.assigned > into.capacity) continue;
    if (typeSeats - from.capacity < need) continue;
    suggestions.push({
      type,
      fromGroup: from.groupNumber,
      intoGroup: into.groupNumber,
      combined: from.assigned + into.assigned,
      capacity: into.capacity,
      message: `${type} group ${from.groupNumber} (${from.assigned} of ${from.capacity}) fits into group ${into.groupNumber} (${into.assigned} of ${into.capacity}).`,
    });
  }
  return suggestions;
}

// students: active students with major, faculty, currentSemester.
// registrations: every registration of those students, with offering.course.code and term populated.
// drafts: advising drafts with student, term, status and courses[].courseCode.
function buildTermDemand({ term, referenceTerm = null, courses = [], offerings = [], students = [], registrations = [], drafts = [] }) {
  const offset = semesterOffset(referenceTerm, term);
  const offeringByCourse = new Map(offerings.map((offering) => [id(offering.course), offering]));
  const courseById = new Map(courses.map((course) => [id(course), course]));

  const record = new Map(students.map((student) => [id(student), {
    passed: new Set(), current: new Set(), unresolved: new Map(), placed: new Set(),
  }]));
  for (const registration of registrations) {
    const entry = record.get(id(registration.student));
    const code = registration.offering?.course?.code;
    if (!entry || !code) continue;
    const inTerm = id(registration.term) === id(term);
    if (registration.academicResult === 'passed') entry.passed.add(code);
    else if (['failed', 'unattended'].includes(registration.academicResult)) {
      const at = new Date(registration.term?.termStart || 0).getTime();
      if (!entry.unresolved.has(code) || at >= entry.unresolved.get(code)) entry.unresolved.set(code, at);
    } else if (registration.status !== 'dropped') {
      if (inTerm) entry.placed.add(code);
      else entry.current.add(code);
    }
  }
  for (const draft of drafts) {
    const entry = record.get(id(draft.student));
    if (!entry || id(draft.term) !== id(term)) continue;
    for (const course of draft.courses || []) if (course.courseCode) entry.placed.add(course.courseCode);
  }

  const rows = [];
  for (const course of courses) {
    const offering = offeringByCourse.get(id(course)) || null;
    const inSeason = !course.offeringSeason?.length || course.offeringSeason.includes(term.name);
    let placed = 0; let repeating = 0; let onPlan = 0;
    for (const student of students) {
      const entry = record.get(id(student));
      if (entry.placed.has(course.code)) { placed += 1; continue; }
      // Passed, out of season, or being taken in another term right now: no seat needed.
      if (entry.passed.has(course.code) || entry.current.has(course.code) || !inSeason) continue;
      if (course.faculty && student.faculty && course.faculty !== student.faculty) continue;
      if (course.majors?.length && !course.majors.includes(student.major)) continue;
      if (entry.unresolved.has(course.code)) { repeating += 1; continue; }
      if (course.type === 'elective' || offset == null || offset < 0) continue;
      const recommended = semesterOf(course, student.major);
      const semester = Number(student.currentSemester || 0) + offset;
      if (!Number.isFinite(recommended) || !semester || recommended > semester) continue;
      // A course being taken now counts as passed when planning a later term.
      const done = (code) => entry.passed.has(code) || (offset > 0 && entry.current.has(code));
      if ((course.prerequisites || []).every(done)) onPlan += 1;
    }
    const need = placed + repeating + onPlan;
    if (!offering && !need) continue;
    const { seats, bottleneck, byType } = seatSummary(course, offering);
    const shortfall = Math.max(0, need - seats);
    rows.push({
      courseId: id(course),
      offeringId: offering ? id(offering) : null,
      code: course.code,
      name: course.name,
      type: course.type,
      published: Boolean(offering?.published),
      need,
      demand: { placed, repeating, onPlan },
      seats,
      shortfall,
      spare: Math.max(0, seats - need),
      bottleneck: shortfall ? bottleneck : null,
      seatsByType: byType,
      status: !offering ? 'no-offering' : shortfall ? 'shortfall' : 'ok',
      // The first free group number of each session type, for the "Add group" form.
      nextGroupNumber: bottleneck ? nextGroup(offering, bottleneck) : 1,
      nextGroupByType: Object.fromEntries(TYPES.map((type) => [type, nextGroup(offering, type)])),
      merges: offering ? mergeSuggestions(course, offering, need) : [],
    });
  }
  // Offerings whose course is missing from the catalogue list are still shown.
  for (const offering of offerings) {
    if (courseById.has(id(offering.course))) continue;
    const course = offering.course && typeof offering.course === 'object' ? offering.course : {};
    const { seats, byType } = seatSummary(course, offering);
    rows.push({ courseId: id(offering.course), offeringId: id(offering), code: course.code || 'Unknown course', name: course.name || '',
      type: course.type || null, published: Boolean(offering.published), need: 0, demand: { placed: 0, repeating: 0, onPlan: 0 },
      seats, shortfall: 0, spare: seats, bottleneck: null, seatsByType: byType, status: 'ok', nextGroupNumber: 1,
      nextGroupByType: Object.fromEntries(TYPES.map((type) => [type, nextGroup(offering, type)])), merges: [] });
  }
  rows.sort((a, b) => b.shortfall - a.shortfall || a.code.localeCompare(b.code));

  return {
    rows,
    summary: {
      courses: rows.length,
      shortfalls: rows.filter((row) => row.shortfall > 0).length,
      studentsWithoutSeat: rows.reduce((sum, row) => sum + row.shortfall, 0),
      mergeCandidates: rows.reduce((sum, row) => sum + row.merges.length, 0),
      students: students.length,
    },
    cohortDemand: offset != null && offset >= 0,
  };
}

module.exports = { buildTermDemand, seatSummary, mergeSuggestions, semesterOffset };
