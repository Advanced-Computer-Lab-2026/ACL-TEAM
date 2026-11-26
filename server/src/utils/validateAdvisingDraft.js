const { creditHourSummary } = require('./draftScheduleRules');
const { overlaps } = require('./requestScheduleRules');
const { bachelorCategory, bachelorCoverage } = require('./bachelorProjectRules');

// Requirements 79–80. Collect every issue rather than stopping at the first one.
// Slot assignment reserves seats: a full slot is valid for an existing assignee.
// Req 60 - humanities courses count as humanities; every other course counts as core.
const bachelorCourseCounts = (courses = []) => ({
  huma: courses.filter((course) => bachelorCategory(course) === 'huma').length,
  core: courses.filter((course) => bachelorCategory(course) !== 'huma').length,
});

module.exports = function validateAdvisingDraft(draft, context) {
  const issues = [];
  const add = (code, message, courseCode) => issues.push({ code, message, ...(courseCode ? { courseCode } : {}) });
  if (!draft) return { valid: false, issues: [{ code: 'NO_DRAFT', message: 'Open a draft schedule first.' }] };
  if (!draft.term || !context.term || String(draft.term) !== String(context.term._id)) add('MISSING_TERM', 'Assign an existing academic term to the draft.');
  if (!draft.courses?.length && !draft.bachelorProject) add('NO_COURSES', 'Add the required courses to the schedule.');
  const selected = new Set((draft.courses || []).map((c) => c.courseCode));
  for (const course of context.mandatory) {
    if (!selected.has(course.code)) add('MISSING_MANDATORY_COURSE', `Include mandatory course ${course.code}, or obtain an approved removal.`, course.code);
  }
  const passed = new Set((context.registrations || []).filter((r) => r.academicResult === 'passed').map((r) => r.offering?.course?.code));
  const sessions = [];
  const seen = new Set();
  const hourCourses = [];
  for (const entry of draft.courses || []) {
    const code = entry.courseCode;
    if (seen.has(code)) add('DUPLICATE_COURSE', `${code} is included more than once.`, code);
    seen.add(code);
    const course = context.courseByCode.get(code);
    hourCourses.push({ ...entry, creditHours: course?.creditHours ?? entry.creditHours });
    if (!course || String(course._id) !== String(entry.course)) {
      add('INVALID_COURSE', `${code} no longer matches the student's course catalogue.`, code);
      continue;
    }
    for (const prerequisite of course.prerequisites || []) {
      if (!passed.has(prerequisite)) add('UNMET_PREREQUISITE', `${code} requires a passing result in ${prerequisite}.`, code);
    }
    const offering = context.offeringByCourse.get(String(course._id));
    if (!offering || !offering.published || (course.offeringSeason?.length && !course.offeringSeason.includes(context.term?.name))) {
      add('UNPUBLISHED_OFFERING', `${code} needs a published offering in the draft term.`, code);
    }
    const assigned = (entry.assignedSlots || []).map(String);
    const slots = offering?.slots || [];
    if (!slots.length) add('MISSING_REQUIRED_SLOT', `${code} has no available lecture, tutorial or lab slots.`, code);
    for (const type of ['Lecture', 'Tutorial', 'Lab']) {
      const required = Number(course[`${type.toLowerCase()}Hours`]) > 0 || slots.some((s) => s.type === type);
      // Catalogue contact hours use two academic hours per timetable session.
      const requiredCount = required ? Math.max(1, Math.ceil(Number(course[`${type.toLowerCase()}Hours`] || 0) / 2)) : 0;
      const assignedCount = slots.filter((s) => s.type === type && assigned.includes(String(s._id))).length;
      if (assignedCount < requiredCount) {
        add('MISSING_REQUIRED_SLOT', requiredCount === 1 ? `Assign a ${type.toLowerCase()} slot for ${code}.`
          : `Assign all ${requiredCount} required ${type.toLowerCase()} sessions for ${code} (${assignedCount} assigned).`, code);
      }
    }
    if (new Set(assigned).size !== assigned.length) add('DUPLICATE_SLOT', `${code} includes a duplicate session assignment.`, code);
    for (const slotId of new Set(assigned)) {
      const slot = slots.find((s) => String(s._id) === slotId);
      if (!slot) { add('INVALID_SLOT', `${code} has an assigned slot that is not in its term offering.`, code); continue; }
      if (slot.assignedCount > slot.maxCapacity) add('CAPACITY_EXCEEDED', `${code} ${slot.type} group ${slot.groupNumber} exceeds its capacity.`, code);
      if (!(slot.assignedCount >= 1)) add('UNRESERVED_SLOT', `${code} ${slot.type} group ${slot.groupNumber} has no reserved seat recorded.`, code);
      sessions.push({ code, slot });
    }
  }
  for (let i = 0; i < sessions.length; i += 1) {
    for (let j = i + 1; j < sessions.length; j += 1) {
      const a = sessions[i], b = sessions[j];
      if (overlaps(a.slot, b.slot)) add('TIMETABLE_CLASH', `${a.code} ${a.slot.type} and ${b.code} ${b.slot.type} overlap on ${a.slot.day} (${a.slot.startTime}–${a.slot.endTime} / ${b.slot.startTime}–${b.slot.endTime}).`, a.code);
    }
  }
  const hours = creditHourSummary(hourCourses, context.allowance, context.onProbation ? 0 : draft.approvedExtraHours || 0);
  if (hours.limit == null) add('UNKNOWN_ALLOWANCE', 'The student has no configured credit-hour allowance.');
  else if (hours.selected > hours.limit) add('CREDIT_HOURS_EXCEEDED', `${hours.selected} selected credit hours exceed the allowed or approved limit of ${hours.limit}.`);
  if (draft.bachelorProject) {
    if (draft.bachelorProject.semester !== context.term?.name) add('PROJECT_TERM_MISMATCH', 'The bachelor project must use the same Winter or Spring term as the schedule.');
    for (const course of bachelorCoverage(draft, context.extraRequests, context.courseByCode)) {
      if (!course.approved) add('PROJECT_APPROVAL_REQUIRED', `Obtain extra-hours approval for all credit hours of ${course.code} taken with the bachelor project.`, course.code);
    }
    const { core, huma } = bachelorCourseCounts((draft.courses || []).map((entry) => ({ ...entry,
      ...context.courseByCode.get(entry.courseCode) })));
    if (core > 2) add('BACHELOR_COURSE_LIMIT', `With the bachelor project at most two core courses are allowed (${core} selected). Remove courses or request a mandatory-course removal.`);
    if (huma > 2) add('BACHELOR_COURSE_LIMIT', `With the bachelor project at most two humanities courses are allowed (${huma} selected).`);
  }
  return { valid: issues.length === 0, issues, hours };
};
module.exports.bachelorCourseCounts = bachelorCourseCounts;
