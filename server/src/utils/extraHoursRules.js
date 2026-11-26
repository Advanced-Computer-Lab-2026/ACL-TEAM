const { PRICE_PER_HOUR, MAX_TOTAL_HOURS, MAX_EXTRA_NOT_GRADUATING } = require('../constants/extraHours');
const { bachelorCategory } = require('./bachelorProjectRules');

// Req 83 - rules for an Advisor's extra-hours request. Pure functions: the controller
// loads the data and these decide what may be requested.
//
// Extra hours raise the student's credit-hour limit for one term. An item asks for some
// (or all) of one course's hours: when a 4-hour course is added with 2 hours left in the
// allowance, the Advisor requests 2 extra hours for it. The price per hour depends on the
// course (EGP 1,000 if repeated, EGP 800 if new) and is calculated by the model.

const MAX_ITEMS = 10;
const hoursText = (n) => `${n} credit hour${n === 1 ? '' : 's'}`;

// A request keeps or seeks its hours unless it was rejected, withdrawn, cancelled or refunded.
function isLiveRequest(request) {
  return ['Pending', 'Approved'].includes(request.decision?.status || 'Pending')
    && !['Cancelled', 'Refunded'].includes(request.settlement?.status);
}

// Extra hours the student already has or has asked for in the term. Settled requests
// (hoursActive) are added to the draft's approvedExtraHours, so the larger of the two is
// used for them; requests still waiting for a decision or a payment are added on top.
function committedExtraHours(requests = [], draftApprovedExtraHours = 0) {
  const live = requests.filter(isLiveRequest);
  const sum = (list) => list.reduce((total, request) => total + (Number(request.requestedHours) || 0), 0);
  const active = sum(live.filter((request) => request.hoursActive));
  const waiting = sum(live.filter((request) => !request.hoursActive));
  return Math.max(Number(draftApprovedExtraHours) || 0, active) + waiting;
}

// The most credit hours the student may reach in the term with extra hours.
function maxAllowedHours(standardAllowance, graduatingWithinYear) {
  if (standardAllowance == null) return null;
  return graduatingWithinYear
    ? MAX_TOTAL_HOURS
    : Math.min(MAX_TOTAL_HOURS, standardAllowance + MAX_EXTRA_NOT_GRADUATING);
}

// The eligibility checks saved on the request and shown to the Coordinator (req 84).
// `problems` lists what blocks the request; the stored fields match ExtraHoursRequest.eligibility.
function checkEligibility({
  standardAllowance, allowance, onProbation, graduatingWithinYear,
  currentHours = 0, committedHours = 0, requestedHours = 0,
}) {
  const notes = [];
  const problems = [];
  const max = maxAllowedHours(standardAllowance, graduatingWithinYear);
  const limit = allowance == null ? null : allowance + committedHours;

  if (onProbation) {
    notes.push('On probation: probation students cannot receive extra hours.');
    problems.push('Probation students cannot receive extra hours.');
  } else {
    notes.push('Not on probation.');
  }

  if (standardAllowance == null) {
    problems.push("No standard credit-hour allowance is set for this student's semester, so extra hours cannot be calculated.");
  } else if (!onProbation) {
    notes.push(graduatingWithinYear
      ? `Graduates within one year: may reach the ${MAX_TOTAL_HOURS}-hour maximum.`
      : `Does not graduate within one year: at most ${MAX_EXTRA_NOT_GRADUATING} hours above the standard allowance of ${standardAllowance} (${max} hours).`);
  }

  const totalHours = limit == null ? null : limit + requestedHours;
  if (!onProbation && max != null && limit != null && requestedHours > 0) {
    notes.push(`${allowance} allowed + ${committedHours} already approved or requested + ${requestedHours} in this request = ${totalHours} of ${max} hours.`);
    if (totalHours > max) {
      problems.push(`This request would raise the limit to ${hoursText(totalHours)}, above the ${max}-hour maximum.`);
    }
  }

  const availableHours = onProbation || max == null || limit == null ? 0 : Math.max(0, max - limit);
  return {
    onProbation: Boolean(onProbation),
    graduatingWithinYear: Boolean(graduatingWithinYear),
    standardAllowance,
    currentHours,
    maxAllowedHours: max,
    passed: problems.length === 0,
    notes,
    // Not stored; returned to the Advisor's form.
    allowance,
    committedHours,
    totalHours,
    availableHours,
    problems,
  };
}

// The fields of a check that ExtraHoursRequest.eligibility stores.
function storedEligibility(check) {
  const { onProbation, graduatingWithinYear, standardAllowance, currentHours, maxAllowedHours: max, passed, notes } = check;
  return { onProbation, graduatingWithinYear, standardAllowance, currentHours, maxAllowedHours: max, passed, notes };
}

// Courses the Advisor may request extra hours for in the draft's term: offered mandatory
// courses and eligible other courses that are not in the draft yet. `context` is what
// draftScheduleController.buildContext returns, so the list matches the draft page.
function requestableCourses(context, draft, requests = []) {
  const inDraft = new Set((draft?.courses || []).map((course) => course.courseCode));
  const requestedIn = new Map();
  for (const request of requests.filter(isLiveRequest)) {
    for (const item of request.items || []) requestedIn.set(item.code, request.code);
  }
  // Courses failed or not attended before are charged at the repeated-course price.
  const repeatedCodes = new Set((context.registrations || [])
    .filter((registration) => ['failed', 'unattended'].includes(registration.academicResult))
    .map((registration) => registration.offering?.course?.code)
    .filter(Boolean));

  const toCourse = (course, mandatory) => {
    const catalogCourse = context.courseByCode?.get(course.code);
    if (!catalogCourse) return null;
    const repeated = mandatory || repeatedCodes.has(course.code);
    return {
      courseId: catalogCourse._id,
      code: course.code,
      name: course.name,
      category: draft?.bachelorProject ? bachelorCategory(catalogCourse) : course.category || catalogCourse.type,
      creditHours: catalogCourse.creditHours,
      mandatory,
      repeated,
      pricePerHour: repeated ? PRICE_PER_HOUR.repeated : PRICE_PER_HOUR.new,
      requestedIn: requestedIn.get(course.code) || null,
    };
  };

  return [
    ...(context.mandatory || []).filter((course) => course.offeredInTerm && (draft?.bachelorProject || !inDraft.has(course.code))).map((course) => toCourse(course, true)),
    ...(context.eligible || []).filter((course) => draft?.bachelorProject || !inDraft.has(course.code)).map((course) => toCourse(course, false)),
  ].filter((course) => course && (!draft?.bachelorProject || course.code !== draft.bachelorProject.courseCode));
}

// Checks the courses and hours sent by the Advisor. Returns the items to save, or the
// problem with each course keyed by its code (`items` for the list as a whole).
function validateItems(rawItems, courses, fullCourseHours = false) {
  const errors = {};
  if (!Array.isArray(rawItems) || !rawItems.length) {
    return { items: [], errors: { items: 'Choose at least one course and the extra hours it needs' } };
  }
  if (rawItems.length > MAX_ITEMS) {
    return { items: [], errors: { items: `Request extra hours for at most ${MAX_ITEMS} courses at a time` } };
  }
  const byCode = new Map(courses.map((course) => [course.code, course]));
  const seen = new Set();
  const items = [];
  for (const raw of rawItems) {
    const code = typeof raw?.courseCode === 'string' ? raw.courseCode.trim() : '';
    const course = byCode.get(code);
    if (!code) {
      errors.items = 'Every course needs a course code';
      continue;
    }
    if (seen.has(code)) {
      errors[code] = `${code} is listed more than once`;
      continue;
    }
    seen.add(code);
    if (!course) {
      errors[code] = `${code} cannot be requested for this student in this term`;
      continue;
    }
    if (course.requestedIn) {
      errors[code] = `${code} is already in extra-hours request ${course.requestedIn}`;
      continue;
    }
    const hours = Number(raw.hours);
    if (fullCourseHours && hours !== course.creditHours) {
      errors[code] = `Courses taken with the bachelor project require approval and payment for all ${course.creditHours} credit hours of ${code}`;
      continue;
    }
    if (!Number.isInteger(hours) || hours < 1 || hours > course.creditHours) {
      errors[code] = `Request a whole number of hours from 1 to ${course.creditHours} for ${code}`;
      continue;
    }
    items.push({ course: course.courseId, code, name: course.name, creditHours: hours, repeated: course.repeated });
  }
  return { items: Object.keys(errors).length ? [] : items, errors };
}

module.exports = {
  isLiveRequest,
  committedExtraHours,
  maxAllowedHours,
  checkEligibility,
  storedEligibility,
  requestableCourses,
  validateItems,
};
