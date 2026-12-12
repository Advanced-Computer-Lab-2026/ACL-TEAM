const mongoose = require('mongoose');
const User = require('../models/User');
const Course = require('../models/Course');
const Term = require('../models/Term');
const CourseOffering = require('../models/CourseOffering');
const CourseRegistration = require('../models/CourseRegistration');
const AdvisingScheduleDraft = require('../models/AdvisingScheduleDraft');
const MandatoryCourseRemovalRequest = require('../models/MandatoryCourseRemovalRequest');
const SchedulingPreference = require('../models/SchedulingPreference');
const ROLES = require('../constants/roles');
const validateAdvisingDraft = require('../utils/validateAdvisingDraft');
const { bachelorCategory, bachelorProjectState } = require('../utils/bachelorProjectRules');
const recordWorkflowAction = require('../utils/recordWorkflowAction');
const { notifyAdvisingScheduleReview } = require('../services/notificationService');
const { notifyAfterCommit, transaction, overlaps } = require('../utils/requestScheduleRules');
const { mandatoryCourseCandidates } = require('../utils/mandatoryCourseCandidates');
const { calculateCreditHourAllowances } = require('../utils/advisingStudentSummary');
const {
  pickAdvisingTerm, mandatoryCourseList, eligibleOtherCourses, creditHourSummary,
} = require('../utils/draftScheduleRules');
const { suggestTimetables } = require('../utils/timetableSuggestions');

// Req 63 - Advisor / Coordinator select the mandatory courses to include in an advising
//          student's draft. They are chosen before any other course and use up the allowance.
// Req 70 - Advisor / Coordinator view the other courses the student is eligible to take in the term.
// Req 71 - Advisor / Coordinator add an eligible non-mandatory course to the draft.
// Req 72 - Advisor / Coordinator remove a non-mandatory course from the draft.
// Req 73 - Advisor / Coordinator view the selected, allowed, extra and remaining credit hours.
// Req 74 - Advisor / Coordinator save an incomplete schedule as a draft and continue it later.
// The draft itself is opened by req 62 (studentDetailsController.openDraftSchedule).

const EDITABLE = ['Draft', 'Reopened'];
const STUDENT_FIELDS = 'studentId fullName role advisor faculty major currentSemester gpa academicStanding';

const hoursText = (n) => `${n} credit hour${n === 1 ? '' : 's'}`;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

async function loadStudent(req) {
  const id = String(req.params.studentId || '');
  const query = mongoose.Types.ObjectId.isValid(id) ? User.findById(id)
    : User.findOne(id.includes('@') ? { email: id.toLowerCase() } : { studentId: id });
  const student = await query.select(`${STUDENT_FIELDS} email`).lean();
  if (!student || student.role !== ROLES.ADVISING_STUDENT) throw new HttpError(404, 'Advising student not found');
  // Same rule as opening the draft: an advisor works only on their own students.
  if (req.user.role === ROLES.ADVISOR && String(student.advisor) !== String(req.user._id)) {
    throw new HttpError(404, 'Advising student not found');
  }
  return student;
}

// Loads everything the rules need and works out the mandatory and eligible course lists.
async function buildContext(student, draft, requestedTermId, session = null) {
  const read = (query) => session ? query.session(session) : query;
  const terms = await read(Term.find().select('name academicYear termStart termEnd advisingDeadline').lean());
  let term = null;
  if (draft?.term) term = terms.find((t) => String(t._id) === String(draft.term)) || null;
  else if (requestedTermId) term = terms.find((t) => String(t._id) === String(requestedTermId)) || null;
  if (!term) term = pickAdvisingTerm(terms);

  const queries = [
    Course.find({ faculty: student.faculty, majors: student.major })
      .select('code name type creditHours lectureHours tutorialHours labHours recommendedSemester recommendedSemesterByMajor offeringSeason prerequisites')
      .lean(),
    CourseRegistration.find({ student: student._id })
      .populate({ path: 'offering', populate: { path: 'course', select: 'code name creditHours type' } })
      .populate('term', 'name academicYear termStart termEnd')
      .lean(),
    MandatoryCourseRemovalRequest.find({ student: student._id, status: 'Approved' }).select('courseCode').lean(),
    term ? CourseOffering.find({ term: term._id }).select('course published eligibleGroups slots').lean() : [],
    require('../models/SlotChangeRequest').find({ student: student._id, status: 'Pending' }).select('_id').lean(),
    require('../models/ExtraHoursRequest').find({ student: student._id, term: term?._id || null }).lean(),
  ];
  const results = [];
  if (session) {
    for (const query of queries) results.push(await (Array.isArray(query) ? query : read(query)));
  } else results.push(...await Promise.all(queries));
  const [courses, registrations, approvedRemovals, offerings, pendingSlotRequests, extraRequests] = results;

  // Normalize older catalogue rows for the bachelor companion-course limits.
  if (draft?.bachelorProject) {
    for (const course of courses) {
      if (bachelorCategory(course) === 'huma') course.type = 'huma';
    }
  }

  const courseByCode = new Map(courses.map((course) => [course.code, course]));
  const offeringByCourse = new Map(offerings.map((offering) => [String(offering.course), offering]));
  // Registrations materialized by processing this same draft are not prior study.
  // Otherwise reopening would make a mandatory failed course disappear from validation.
  const academicRegistrations = registrations.filter((r) => r.academicResult || String(r.term?._id) !== String(draft?.term));
  const candidates = mandatoryCourseCandidates(courses, academicRegistrations, new Date(), approvedRemovals.map((r) => r.courseCode));
  const mandatory = mandatoryCourseList(candidates, courseByCode, term, offeringByCourse);
  const mandatoryCodes = new Set(mandatory.map((course) => course.code));
  const eligible = eligibleOtherCourses({ student, courses, registrations: academicRegistrations, term, offeringByCourse, mandatoryCodes });
  const { standardAllowance, allowance } = calculateCreditHourAllowances(student);
  // Req 59 - probation students get a reduced allowance and cannot receive an increase.
  const onProbation = allowance != null && allowance < standardAllowance;

  return { terms, term, courseByCode, offeringByCourse, mandatory, eligible, allowance, onProbation, registrations, pendingSlotRequests, extraRequests };
}

const MAX_NOTE = 1000;

// Req 74 - what an incomplete draft still needs, so whoever continues it knows where to pick up.
function outstandingSteps(draft, context) {
  if (!draft) return [];
  const steps = [];
  const inDraft = new Set((draft.courses || []).map((course) => course.courseCode));
  if (!draft.mandatorySelectedAt) steps.push('Select the mandatory courses');
  const missing = context.mandatory.filter((course) => course.offeredInTerm && !inDraft.has(course.code));
  if (draft.mandatorySelectedAt && missing.length) {
    steps.push(`Mandatory courses offered this term but not included: ${missing.map((course) => course.code).join(', ')}`);
  }
  if (!(draft.courses || []).length) steps.push('Add courses to the schedule');
  if (draft.bachelorProject?.approvalStatus === 'Pending') steps.push('Bachelor project waiting for extra-hours approval');
  return steps;
}

// The term's lecture, tutorial and lab groups for a draft course, for the schedule preview.
function slotsFor(code, context) {
  const course = context.courseByCode.get(code);
  const offering = course && context.offeringByCourse?.get(String(course._id));
  return (offering?.slots || []).map(({ _id, type, groupNumber, day, startTime, endTime, room, maxCapacity, assignedCount }) => ({
    id: _id, type, groupNumber, day, startTime, endTime, room, remainingCapacity: maxCapacity - (assignedCount || 0),
  }));
}

function toResponse(student, draft, context) {
  const draftCourses = draft?.courses || [];
  const inDraft = new Set(draftCourses.map((course) => course.courseCode));
  const hours = creditHourSummary(draftCourses, context.allowance, extraHours(context, draft));
  return {
    student: { id: student._id, studentId: student.studentId, fullName: student.fullName, major: student.major, currentSemester: student.currentSemester },
    term: context.term
      ? { id: context.term._id, name: context.term.name, academicYear: context.term.academicYear }
      : null,
    terms: context.terms
      .slice()
      .sort((a, b) => new Date(b.termStart) - new Date(a.termStart))
      .map((t) => ({ id: t._id, name: t.name, academicYear: t.academicYear })),
    draft: draft
      ? {
        status: draft.status,
        reviewRequiredAfterReopen: Boolean(draft.reviewRequiredAfterReopen),
        reopeningReason: draft.reopeningReason || '',
        reopenedAt: draft.reopenedAt || null,
        editable: EDITABLE.includes(draft.status),
        termLocked: Boolean(draft.term),
        mandatorySelected: Boolean(draft.mandatorySelectedAt),
        courses: draftCourses.map(({ courseCode, courseName, category, creditHours, mandatory }) =>
          ({ courseCode, courseName, category: draft.bachelorProject
            ? bachelorCategory(context.courseByCode.get(courseCode) || { courseCode, courseName, category }) : category,
          creditHours, mandatory: Boolean(mandatory), slots: slotsFor(courseCode, context) }))
          .map((course, index) => ({ ...course, assignedSlots: (draftCourses[index].assignedSlots || []).map(String) })),
        bachelorProject: bachelorProjectState(draft, context.extraRequests, context.courseByCode),
        note: draft.note || '',
        savedAt: draft.savedAt || null,
        savedBy: draft.savedByName || null,
        updatedAt: draft.updatedAt || null,
        outstanding: outstandingSteps(draft, context),
      }
      : null,
    hours: { ...hours, onProbation: context.onProbation },
    validation: validateAdvisingDraft(draft, context),
    processing: require('../utils/scheduleProcessingRules')(draft, context),
    mandatoryCourses: context.mandatory.map((course) => ({ ...course, selected: inDraft.has(course.code) })),
    eligibleCourses: context.eligible.map((course) => ({ ...course, inDraft: inDraft.has(course.code) })),
  };
}

// Seats reserved by a draft course go back to its slots when the course leaves the draft.
async function releaseSeats(draft, entries) {
  for (const entry of entries) {
    for (const slotId of entry.assignedSlots || []) {
      await CourseOffering.updateOne(
        { term: draft.term, course: entry.course, slots: { $elemMatch: { _id: slotId, assignedCount: { $gt: 0 } } } },
        { $inc: { 'slots.$.assignedCount': -1 } }
      );
    }
  }
}

async function loadEditableDraft(student, session = null) {
  const query = AdvisingScheduleDraft.findOne({ student: student._id });
  const draft = await (session ? query.session(session) : query);
  if (!draft) throw new HttpError(409, 'Open a draft schedule for this student first');
  if (!EDITABLE.includes(draft.status) || draft.processedAt) {
    throw new HttpError(409, `The schedule is "${draft.status}" and can no longer be edited`);
  }
  return draft;
}

const extraHours = (context, draft) => (context.onProbation ? 0 : draft?.approvedExtraHours || 0);

const fail = (res, err, fallback) => {
  if (err instanceof HttpError) return res.status(err.status).json({ message: err.message });
  console.error(`${fallback}:`, err.message);
  return res.status(500).json({ message: fallback });
};

// GET /api/students/:studentId/draft-schedule?termId=
exports.getDraftSchedule = async (req, res) => {
  try {
    const student = await loadStudent(req);
    const draft = await AdvisingScheduleDraft.findOne({ student: student._id }).lean();
    const context = await buildContext(student, draft, req.query.termId);
    return res.json(toResponse(student, draft, context));
  } catch (err) {
    return fail(res, err, 'Could not load the draft schedule');
  }
};

// PUT /api/students/:studentId/draft-schedule/mandatory-courses  body: { courseCodes: [...], termId? }
// Replaces the mandatory part of the draft. Other courses already in the draft are kept.
exports.selectMandatoryCourses = async (req, res) => {
  try {
    const codes = req.body?.courseCodes;
    if (!Array.isArray(codes) || codes.some((code) => typeof code !== 'string')) {
      return res.status(400).json({ message: 'Send the selected mandatory courses as a list called courseCodes' });
    }
    const student = await loadStudent(req);
    const draft = await loadEditableDraft(student);
    const context = await buildContext(student, draft, req.body.termId);
    if (!context.term) return res.status(409).json({ message: 'No academic term exists to schedule courses in' });
    if (draft.bachelorProject && draft.bachelorProject.semester !== context.term.name) {
      return res.status(409).json({ message: 'Select the same term as the bachelor project before adding courses.' });
    }

    const mandatoryByCode = new Map(context.mandatory.map((course) => [course.code, course]));
    const selected = [...new Set(codes.map((code) => code.trim()))];
    for (const code of selected) {
      const course = mandatoryByCode.get(code);
      if (!course) return res.status(400).json({ message: `${code} is not one of this student's mandatory courses` });
      if (!course.offeredInTerm) {
        return res.status(400).json({ message: `${code} is not offered in ${context.term.name} ${context.term.academicYear}` });
      }
    }

    const others = draft.courses.filter((course) => !course.mandatory && !mandatoryByCode.has(course.courseCode));
    const previous = new Map(draft.courses.map((course) => [course.courseCode, course]));
    const chosen = selected.map((code) => {
      const course = context.courseByCode.get(code);
      return {
        course: course._id, courseCode: code, courseName: course.name,
        category: course.type, creditHours: course.creditHours, mandatory: true,
        // A mandatory course that stays selected keeps its assigned sessions.
        assignedSlots: previous.get(code)?.assignedSlots || [],
      };
    });
    const dropped = draft.courses.filter((course) => course.assignedSlots?.length
      && !selected.includes(course.courseCode) && !others.includes(course));
    const hours = creditHourSummary([...chosen, ...others], context.allowance, extraHours(context, draft));
    if (hours.remaining != null && hours.remaining < 0) {
      const mandatoryOver = hours.mandatoryHours - hours.limit;
      return res.status(409).json({
        message: mandatoryOver > 0
          ? `The mandatory courses need ${hoursText(hours.mandatoryHours)} but only ${hoursText(hours.limit)} are allowed. Approved extra hours are needed for ${hoursText(mandatoryOver)}.`
          : `Mandatory courses come first: remove other courses worth ${hoursText(-hours.remaining)} before adding these.`,
      });
    }

    draft.courses = [...chosen, ...others];
    draft.term = context.term._id;
    draft.mandatorySelectedAt = new Date();
    await draft.save();
    if (dropped.length) await releaseSeats(draft, dropped);

    const saved = draft.toObject();
    return res.json({
      message: selected.length
        ? `${selected.length} mandatory course${selected.length === 1 ? '' : 's'} saved in the draft schedule.`
        : 'No mandatory courses were selected for this draft.',
      ...toResponse(student, saved, context),
    });
  } catch (err) {
    return fail(res, err, 'Could not save the mandatory courses');
  }
};

// POST /api/students/:studentId/draft-schedule/courses  body: { courseCode }
exports.addCourse = async (req, res) => {
  try {
    const code = typeof req.body?.courseCode === 'string' ? req.body.courseCode.trim() : '';
    if (!code) return res.status(400).json({ message: 'Choose a course to add' });
    const student = await loadStudent(req);
    const draft = await loadEditableDraft(student);
    if (!draft.mandatorySelectedAt) {
      return res.status(409).json({ message: 'Select the mandatory courses first. Other courses can be added after them.' });
    }
    const context = await buildContext(student, draft);

    if (context.mandatory.some((course) => course.code === code)) {
      return res.status(400).json({ message: `${code} is a mandatory course. Add it from the mandatory courses list.` });
    }
    if (draft.courses.some((course) => course.courseCode === code)) {
      return res.status(409).json({ message: `${code} is already in the draft schedule` });
    }
    const eligible = context.eligible.find((course) => course.code === code);
    if (!eligible) {
      return res.status(400).json({
        message: `${code} is not an eligible course for this student in ${context.term.name} ${context.term.academicYear}`,
      });
    }

    // Req 60 - with the bachelor project, at most two core and two humanities courses.
    if (draft.bachelorProject) {
      const isHuma = bachelorCategory(context.courseByCode.get(code)) === 'huma';
      const sameKind = draft.courses.filter((course) => (bachelorCategory(course) === 'huma') === isHuma).length;
      if (sameKind >= 2) {
        return res.status(409).json({
          message: `With the bachelor project the schedule may include at most two ${isHuma ? 'humanities' : 'core'} courses`,
        });
      }
    }

    const course = context.courseByCode.get(code);
    const entry = {
      course: course._id, courseCode: code, courseName: course.name,
      category: course.type, creditHours: course.creditHours, mandatory: false,
    };
    const hours = creditHourSummary([...draft.courses, entry], context.allowance, extraHours(context, draft));
    if (hours.remaining != null && hours.remaining < 0) {
      const left = hours.limit - (hours.selected - entry.creditHours);
      return res.status(409).json({
        message: `${code} needs ${hoursText(entry.creditHours)} but only ${hoursText(Math.max(0, left))} ${Math.max(0, left) === 1 ? 'remains' : 'remain'}. Approved extra hours are needed to add it.`,
      });
    }

    draft.courses.push(entry);
    await draft.save();
    return res.status(201).json({
      message: `${code} ${course.name} was added to the draft schedule.`,
      ...toResponse(student, draft.toObject(), context),
    });
  } catch (err) {
    return fail(res, err, 'Could not add the course');
  }
};

// DELETE /api/students/:studentId/draft-schedule/courses/:courseCode  (req 72)
// Only courses chosen on top of the mandatory ones can be removed here. Mandatory courses are
// changed through the mandatory list (req 63) or an approved removal request (reqs 64, 69).
exports.removeCourse = async (req, res) => {
  try {
    const code = String(req.params.courseCode || '').trim();
    const student = await loadStudent(req);
    const draft = await loadEditableDraft(student);
    const entry = draft.courses.find((course) => course.courseCode === code);
    if (!entry) return res.status(404).json({ message: `${code} is not in the draft schedule` });
    if (entry.mandatory) {
      return res.status(400).json({
        message: `${code} is a mandatory course. Untick it in the mandatory courses list or request its removal.`,
      });
    }

    draft.courses = draft.courses.filter((course) => course.courseCode !== code);
    await draft.save();
    if (entry.assignedSlots?.length) await releaseSeats(draft, [entry]);
    const context = await buildContext(student, draft);
    return res.json({
      message: `${code} ${entry.courseName} was removed from the draft schedule.`,
      ...toResponse(student, draft.toObject(), context),
    });
  } catch (err) {
    return fail(res, err, 'Could not remove the course');
  }
};

// PUT /api/students/:studentId/draft-schedule/slots  body: { assignments: [{ courseCode, slotIds: [...] }] }
// Reqs 76-78 - assign, change or remove a student's lecture, tutorial and lab slots.
// Courses left out of the body keep their sessions; an empty slotIds list removes them.
// Sessions may not overlap, and seats are reserved in the same transaction, so two users
// cannot take the same final seat.
exports.assignSlots = async (req, res) => {
  try {
    const assignments = req.body?.assignments;
    const valid = Array.isArray(assignments) && assignments.every((a) => a && typeof a.courseCode === 'string'
      && Array.isArray(a.slotIds) && a.slotIds.every((slotId) => mongoose.isValidObjectId(slotId)));
    if (!valid) return res.status(400).json({ message: 'Send the slot assignments as a list of courses with their slot ids' });
    const student = await loadStudent(req);

    await transaction(async (session) => {
      const draft = await loadEditableDraft(student, session);
      if (!draft.term) throw new HttpError(409, 'Save the mandatory courses first so the draft has a term');
      const offerings = await CourseOffering.find({ term: draft.term, course: { $in: draft.courses.map((c) => c.course) } }).session(session).lean();
      const offeringOf = (entry) => offerings.find((o) => String(o.course) === String(entry.course));
      for (const wanted of assignments) {
        if (!draft.courses.some((c) => c.courseCode === wanted.courseCode)) throw new HttpError(400, `${wanted.courseCode} is not in the draft schedule`);
      }

      const sessions = [];
      const changes = []; // { offering, slot, code, delta }
      for (const entry of draft.courses) {
        const offering = offeringOf(entry);
        const current = (entry.assignedSlots || []).map(String);
        const wanted = assignments.find((a) => a.courseCode === entry.courseCode);
        const next = wanted ? [...new Set(wanted.slotIds.map(String))] : current;
        const slotById = new Map((offering?.slots || []).map((slot) => [String(slot._id), slot]));
        if (wanted && next.length && !offering?.published) throw new HttpError(409, `${entry.courseCode} has no published offering in the draft term`);
        for (const slotId of next) {
          const slot = slotById.get(slotId);
          if (!slot) {
            if (wanted) throw new HttpError(400, `${entry.courseCode} has no such lecture, tutorial or lab slot this term`);
            continue; // a stale stored slot is reported by the draft validation
          }
          sessions.push({ code: entry.courseCode, slot });
          if (!current.includes(slotId)) changes.push({ offering, slot, code: entry.courseCode, delta: 1 });
        }
        for (const slotId of current) {
          if (!next.includes(slotId) && slotById.has(slotId)) changes.push({ offering, slot: slotById.get(slotId), code: entry.courseCode, delta: -1 });
        }
        entry.assignedSlots = next;
      }

      for (let i = 0; i < sessions.length; i += 1) {
        for (let j = i + 1; j < sessions.length; j += 1) {
          const a = sessions[i]; const b = sessions[j];
          if (overlaps(a.slot, b.slot)) {
            throw new HttpError(409, `${a.code} ${a.slot.type} and ${b.code} ${b.slot.type} overlap on ${a.slot.day} (${a.slot.startTime}-${a.slot.endTime} / ${b.slot.startTime}-${b.slot.endTime})`);
          }
        }
      }

      // Release first, then reserve. Each reservation only succeeds while a seat is still free.
      for (const { offering, slot } of changes.filter((c) => c.delta < 0)) {
        await CourseOffering.updateOne(
          { _id: offering._id, slots: { $elemMatch: { _id: slot._id, assignedCount: { $gt: 0 } } } },
          { $inc: { 'slots.$.assignedCount': -1 } }, { session }
        );
      }
      for (const { offering, slot, code } of changes.filter((c) => c.delta > 0)) {
        const reserved = await CourseOffering.updateOne(
          { _id: offering._id, slots: { $elemMatch: { _id: slot._id, assignedCount: { $lt: slot.maxCapacity } } } },
          { $inc: { 'slots.$.assignedCount': 1 } }, { session }
        );
        if (reserved.modifiedCount !== 1) throw new HttpError(409, `${code} ${slot.type} group ${slot.groupNumber} is full. Choose another group.`);
      }
      await draft.save({ session });
    });

    const draft = await AdvisingScheduleDraft.findOne({ student: student._id }).lean();
    const context = await buildContext(student, draft);
    return res.json({ message: 'Slot assignments saved.', ...toResponse(student, draft, context) });
  } catch (err) {
    return fail(res, err, 'Could not save slot assignments');
  }
};

// PUT /api/students/:studentId/draft-schedule/save  body: { note? }  (req 74)
// Course changes are stored as they are made; this records a checkpoint with a note so the
// advisor or coordinator can leave an incomplete schedule and continue it later.
exports.saveDraft = async (req, res) => {
  try {
    const note = req.body?.note;
    if (note !== undefined && typeof note !== 'string') return res.status(400).json({ message: 'The note must be text' });
    if ((note || '').trim().length > MAX_NOTE) {
      return res.status(400).json({ message: `The note can be at most ${MAX_NOTE} characters` });
    }
    const student = await loadStudent(req);
    const draft = await loadEditableDraft(student);
    if (note !== undefined) draft.note = note.trim();
    draft.savedAt = new Date();
    draft.savedBy = req.user._id;
    draft.savedByName = req.user.fullName || null;
    if (!draft.bachelorProject || draft.bachelorProject.approvalStatus !== 'Pending') {
      draft.blockingStep = 'Advisor is preparing the draft schedule';
    }
    await draft.save();
    const context = await buildContext(student, draft);
    const response = toResponse(student, draft.toObject(), context);
    return res.json({
      message: response.draft.outstanding.length
        ? 'Draft saved. You can continue editing it later.'
        : 'Draft saved. Check schedule validation before sending it for student review.',
      ...response,
    });
  } catch (err) {
    return fail(res, err, 'Could not save the draft');
  }
};

// Requirement 80: the old schedule-review endpoint also delegates here.
exports.markReadyForReview = async (req, res) => {
  try {
    const student = await loadStudent(req);
    const draft = await AdvisingScheduleDraft.findOne({ student: student._id }).lean();
    if (!draft || !['Draft', 'Reopened', 'Pending Approval'].includes(draft.status) || draft.processedAt) {
      return res.status(409).json({ message: 'Only an unprocessed draft can be sent for student review.' });
    }
    const context = await buildContext(student, draft);
    const validation = validateAdvisingDraft(draft, context);
    if (!validation.valid) return res.status(409).json({ message: 'Resolve all validation issues before sending the schedule for review.', validation });
    const updated = await AdvisingScheduleDraft.findOneAndUpdate(
      { _id: draft._id, status: draft.status, updatedAt: draft.updatedAt, __v: draft.__v, processedAt: null },
      { $set: { status: 'Ready for Student Review', reviewRequiredAfterReopen: false, blockingStep: 'Student must review the draft schedule' }, $inc: { __v: 1 } },
      { new: true }
    );
    if (!updated) return res.status(409).json({ message: 'The schedule changed during validation. Refresh and validate it again.' });
    await notifyAfterCommit(() => recordWorkflowAction(req, student, 'review', 'Ready for Student Review', { term: draft.term }));
    await notifyAfterCommit(() => notifyAdvisingScheduleReview(student, { status: 'Ready for Student Review', recordStudentId: student._id }));
    return res.json({ message: 'Schedule is Ready for Student Review.', workflowStatus: updated.status,
      blockingStep: updated.blockingStep, ...toResponse(student, updated.toObject(), context) });
  } catch (err) { return fail(res, err, 'Could not send the schedule for review'); }
};

// GET /api/students/:studentId/draft-schedule/suggestions
// Smart draft builder: up to three clash-free timetables for the courses in the draft, each scored
// against the student's scheduling preferences. Nothing is saved here; the chosen option is stored
// through PUT .../draft-schedule/slots, which reserves the seats and re-checks every rule.
exports.suggestTimetables = async (req, res) => {
  try {
    const student = await loadStudent(req);
    const draft = await AdvisingScheduleDraft.findOne({ student: student._id }).lean();
    if (!draft) throw new HttpError(409, 'Open a draft schedule for this student first');
    if (!EDITABLE.includes(draft.status) || draft.processedAt) {
      throw new HttpError(409, `The schedule is "${draft.status}" and can no longer be edited`);
    }
    if (!draft.term) throw new HttpError(409, 'Save the mandatory courses first so the draft has a term');
    const [context, preference] = await Promise.all([
      buildContext(student, draft),
      SchedulingPreference.findOne({ student: student._id }).select('items updatedAt').lean(),
    ]);
    const result = suggestTimetables({
      draftCourses: draft.courses || [],
      courseByCode: context.courseByCode,
      offeringByCourse: context.offeringByCourse,
      preferenceItems: preference?.items || [],
    });
    return res.json({
      generatedAt: new Date(),
      student: { id: student._id, studentId: student.studentId, fullName: student.fullName },
      preferencesUpdatedAt: preference?.updatedAt || null,
      ...result,
    });
  } catch (err) {
    return fail(res, err, 'Could not suggest a timetable');
  }
};

// Shared with the transactional processing command.
exports.buildContext = buildContext;
