const mongoose = require('mongoose');
const { DateTime } = require('luxon');
const User = require('../models/User');
const Course = require('../models/Course');
const Term = require('../models/Term');
const AdvisingScheduleDraft = require('../models/AdvisingScheduleDraft');
const ExitExamDecision = require('../models/ExitExamDecision');
const ExitExamRequest = require('../models/ExitExamRequest');
const GraduationPlan = require('../models/GraduationPlan');
const ROLES = require('../constants/roles');
const { UNIVERSITY_TIME_ZONE } = require('../config/googleCalendar');
const { calculateCreditHourAllowances } = require('../utils/advisingStudentSummary');
const { loadHistory } = require('./historyController');
const {
  GraduationPlanError,
  futureTerms,
  reassignGraduationPlan,
} = require('../services/graduationPlanService');
const { notifyGraduationOrExitExamDecision, notifyCoordinators } = require('../services/notificationService');

const STUDENT_ROLES = [ROLES.ADVISING_STUDENT];
const STUDENT_FIELDS = '_id studentId fullName email role faculty major gpa academicStanding currentSemester advisor';
const LOCKED_PLAN_STATUSES = ['Submitted', 'Accepted'];

async function assignedStudents(advisorId) {
  return User.find({ advisor: advisorId, role: { $in: STUDENT_ROLES } })
    .select(STUDENT_FIELDS)
    .sort({ fullName: 1, studentId: 1 })
    .lean();
}

async function studentPlanData(student) {
  const [history, savedPlan, exitExamDecision, exitExamRequest] = await Promise.all([
    loadHistory(student),
    GraduationPlan.findOne({ student: student._id, advisor: student.advisor }).lean()
      .then((plan) => ({ plan, readError: null }))
      .catch((error) => {
        console.error(`Could not read saved graduation plan for ${student.studentId}:`, error.message);
        return { plan: null, readError: error.message };
      }),
    ExitExamDecision.findOne({ student: student._id }).select('courseCode decision note decidedAt').lean(),
    ExitExamRequest.findOne({ student: student._id })
      .select('courseCode reason status responseNote submittedAt reviewedAt')
      .lean(),
  ]);
  let plan = savedPlan.plan;
  if (plan) {
    const courseCodes = [...new Set((plan.terms || []).flatMap((term) => (
      (term.courses || []).map((course) => course.code)
    )).concat((plan.unassignedCourses || []).map((course) => course.code)))];
    if (courseCodes.length) {
      const catalogCourses = await Course.find({
        faculty: student.faculty,
        majors: student.major,
        code: { $in: courseCodes },
      }).select('code offeringSeason creditHours prerequisites').lean();
      const catalogByCode = new Map(catalogCourses.map((course) => (
        [course.code, course]
      )));
      plan = {
        ...plan,
        terms: (plan.terms || []).map((term) => ({
          ...term,
          courses: term.courses.map((course) => ({
            ...course,
            offeringSeasons: catalogByCode.get(course.code)?.offeringSeason || course.offeringSeasons || [],
          })),
        })),
        unassignedCourses: (plan.unassignedCourses || []).map((course) => {
          const catalogCourse = catalogByCode.get(course.code);
          return {
            ...course,
            creditHours: course.creditHours ?? catalogCourse?.creditHours,
            prerequisites: catalogCourse?.prerequisites || course.prerequisites || [],
            offeringSeasons: catalogCourse?.offeringSeason || course.offeringSeasons || [],
          };
        }),
      };
    }
  }
  if (plan && exitExamRequest?.status === 'Approved'
    && plan.exitExamSubstitution?.decision !== 'Passed'
    && !(exitExamDecision?.courseCode === exitExamRequest.courseCode && exitExamDecision.decision === 'Failed')
    && plan.unassignedCourses?.some((course) => course.code === exitExamRequest.courseCode)) {
    plan = {
      ...plan,
      exitExamSubstitution: {
        courseCode: exitExamRequest.courseCode,
        decision: 'Approved',
      },
    };
  } else if (plan?.exitExamSubstitution?.decision === 'Approved'
    && exitExamDecision?.courseCode === plan.exitExamSubstitution.courseCode
    && exitExamDecision.decision === 'Failed') {
    plan = {
      ...plan,
      exitExamSubstitution: { courseCode: null, decision: null },
    };
  }
  return {
    student: {
      id: student._id,
      studentId: student.studentId,
      fullName: student.fullName,
      email: student.email,
      role: student.role,
    },
    plan,
    planReadError: savedPlan.readError,
    failedCourses: history.failedCourses,
    exitExamDecision,
    exitExamRequest,
  };
}

exports.listMine = async (req, res) => {
  try {
    const students = await assignedStudents(req.user._id);
    const results = await Promise.all(students.map(studentPlanData));
    return res.json({ students: results });
  } catch (err) {
    console.error('Could not load assigned graduation plans:', err.message);
    return res.status(500).json({ message: 'Could not load graduation plans' });
  }
};

// Reqs 110-112: the Coordinator's list of submitted and accepted plans. Private drafts
// (including rejected plans, which return to their Advisor as drafts) are never listed.
const VISIBLE_STATUSES = ['Submitted', 'Accepted'];
const cairoDay = (value, edge) => {
  const day = DateTime.fromISO(String(value || ''), { zone: UNIVERSITY_TIME_ZONE });
  return day.isValid ? (edge === 'end' ? day.endOf('day') : day.startOf('day')).toJSDate() : null;
};

exports.listSubmitted = async (req, res) => {
  const status = typeof req.query.status === 'string' ? req.query.status : '';
  const advisor = typeof req.query.advisor === 'string' ? req.query.advisor : '';
  const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
  if (status && !VISIBLE_STATUSES.includes(status)) return res.status(400).json({ message: 'Choose Submitted or Accepted.' });
  if (advisor && !mongoose.Types.ObjectId.isValid(advisor)) return res.status(400).json({ message: 'Invalid advisor filter' });
  const from = req.query.from ? cairoDay(req.query.from) : null;
  const to = req.query.to ? cairoDay(req.query.to, 'end') : null;
  if ((req.query.from && !from) || (req.query.to && !to)) return res.status(400).json({ message: 'Use dates in the form YYYY-MM-DD.' });
  if (from && to && from > to) return res.status(400).json({ message: 'The start date must be on or before the end date.' });

  const query = { status: status || { $in: VISIBLE_STATUSES } };
  if (advisor) query.advisor = advisor;
  if (from || to) query.submittedAt = { ...(from && { $gte: from }), ...(to && { $lte: to }) };
  try {
    const [plans, advisors] = await Promise.all([
      GraduationPlan.find(query)
        .select('student advisor status submittedAt coordinatorDecision remainingCourseCount totalCreditHours')
        .populate('student', 'studentId fullName')
        .populate('advisor', 'fullName email')
        .sort({ submittedAt: -1 })
        .lean(),
      User.find({ role: ROLES.ADVISOR }).select('fullName email').sort({ fullName: 1 }).lean(),
    ]);
    const matches = (plan) => !search || [plan.student?.studentId, plan.advisor?.fullName, plan.advisor?.email]
      .some((value) => String(value || '').toLowerCase().includes(search));
    return res.json({ plans: plans.filter((plan) => plan.student && matches(plan)), advisors });
  } catch (err) {
    console.error('Could not list graduation plans:', err.message);
    return res.status(500).json({ message: 'Could not load graduation plans' });
  }
};

// Req 115: the advising student sees the status and Coordinator response of the newest
// exit-exam request their Advisor submitted for them. The Advisor's reason is included too.
exports.myExitExamRequest = async (req, res) => {
  try {
    const request = await ExitExamRequest.findOne({ student: req.user._id })
      .sort({ createdAt: -1 })
      .select('courseCode reason status responseNote createdAt reviewedAt')
      .lean();
    return res.json({ request: request || null });
  } catch (err) {
    console.error('Could not load the exit-exam request:', err.message);
    return res.status(500).json({ message: 'Could not load your exit-exam request' });
  }
};

// Compare the Advising Student's current study plan with their proposed graduation plan,
// highlighting added, removed, and remaining courses.
exports.myStudyPlanComparison = async (req, res) => {
  try {
    const student = await User.findById(req.user._id)
      .select('_id studentId fullName role faculty major currentSemester')
      .lean();
    if (!student || student.role !== ROLES.ADVISING_STUDENT) {
      return res.status(404).json({ message: 'Advising student not found' });
    }

    const [history, draft, plan] = await Promise.all([
      loadHistory(student),
      AdvisingScheduleDraft.findOne({ student: student._id }).select('courses status').lean(),
      GraduationPlan.findOne({ student: student._id }).lean(),
    ]);

    const currentPlanMap = new Map();
    for (const course of history.currentCourses || []) {
      if (!course?.code) continue;
      currentPlanMap.set(course.code, {
        code: course.code,
        name: course.name,
        creditHours: course.creditHours || 0,
        source: 'Registered (current term)',
      });
    }
    for (const course of draft?.courses || []) {
      const code = course.courseCode;
      if (!code || currentPlanMap.has(code)) continue;
      currentPlanMap.set(code, {
        code,
        name: course.courseName || code,
        creditHours: course.creditHours || 0,
        source: 'Draft schedule',
      });
    }

    const proposedPlanMap = new Map();
    for (const term of plan?.terms || []) {
      const termLabel = `${term.name} ${term.academicYear}`;
      for (const course of term.courses || []) {
        if (!course?.code) continue;
        proposedPlanMap.set(course.code, {
          code: course.code,
          name: course.name,
          creditHours: course.creditHours || 0,
          plannedTerm: termLabel,
        });
      }
    }

    const unassignedMap = new Map();
    for (const course of plan?.unassignedCourses || []) {
      if (!course?.code) continue;
      unassignedMap.set(course.code, {
        code: course.code,
        name: course.name,
        creditHours: course.creditHours || 0,
        reason: course.reason || 'Not yet assigned to a term',
      });
    }

    const exitExamCode = plan?.exitExamSubstitution?.decision === 'Approved'
      ? plan.exitExamSubstitution.courseCode
      : null;

    const addedCourses = [...proposedPlanMap.values()]
      .filter((course) => !currentPlanMap.has(course.code))
      .map((course) => ({
        ...course,
        status: 'Added',
        note: `Scheduled for ${course.plannedTerm}`,
      }));

    const removedMap = new Map();
    if (plan) {
      for (const course of currentPlanMap.values()) {
        if (!proposedPlanMap.has(course.code)) {
          removedMap.set(course.code, {
            code: course.code,
            name: course.name,
            creditHours: course.creditHours,
            status: 'Removed',
            note: course.code === exitExamCode
              ? 'Substituted by approved exit exam'
              : 'In current term only (not in upcoming graduation plan terms)',
          });
        }
      }
      if (exitExamCode && !removedMap.has(exitExamCode)) {
        const match = (history.remainingCourses || []).find((c) => c.code === exitExamCode)
          || unassignedMap.get(exitExamCode);
        removedMap.set(exitExamCode, {
          code: exitExamCode,
          name: match?.name || exitExamCode,
          creditHours: match?.creditHours || 0,
          status: 'Removed',
          note: 'Substituted by approved exit exam',
        });
      }
      for (const course of history.remainingCourses || []) {
        if (!course?.code || proposedPlanMap.has(course.code) || currentPlanMap.has(course.code)
          || unassignedMap.has(course.code) || removedMap.has(course.code)) continue;
        removedMap.set(course.code, {
          code: course.code,
          name: course.name,
          creditHours: course.creditHours || 0,
          status: 'Removed',
          note: 'Omitted from proposed graduation plan',
        });
      }
    }

    const remainingMap = new Map();
    for (const course of history.remainingCourses || []) {
      if (!course?.code) continue;
      const planned = proposedPlanMap.get(course.code);
      const unassigned = unassignedMap.get(course.code);
      const inCurrent = currentPlanMap.has(course.code);
      const status = course.code === exitExamCode
        ? 'Exit exam substitution'
        : planned
          ? `Planned (${planned.plannedTerm})`
          : inCurrent
            ? 'In current study plan'
            : unassigned
              ? 'Unassigned'
              : 'Not yet planned';
      remainingMap.set(course.code, {
        code: course.code,
        name: course.name,
        creditHours: course.creditHours || 0,
        plannedTerm: planned?.plannedTerm || null,
        status,
        note: unassigned?.reason || (planned ? `Scheduled for ${planned.plannedTerm}` : ''),
      });
    }
    for (const course of unassignedMap.values()) {
      if (remainingMap.has(course.code)) continue;
      remainingMap.set(course.code, {
        code: course.code,
        name: course.name,
        creditHours: course.creditHours || 0,
        plannedTerm: null,
        status: 'Unassigned',
        note: course.reason,
      });
    }

    const currentStudyPlan = [...currentPlanMap.values()];
    const proposedGraduationPlan = [...proposedPlanMap.values()];
    const removedCourses = [...removedMap.values()];
    const remainingCourses = [...remainingMap.values()];

    return res.json({
      student: {
        id: student._id,
        fullName: student.fullName,
        studentId: student.studentId,
        major: student.major || null,
        currentSemester: student.currentSemester ?? null,
      },
      hasPlan: Boolean(plan),
      planStatus: plan?.status || null,
      summary: {
        currentCount: currentStudyPlan.length,
        proposedCount: proposedGraduationPlan.length,
        addedCount: addedCourses.length,
        removedCount: removedCourses.length,
        remainingCount: remainingCourses.length,
        completedCount: (history.completedCourses || []).length,
      },
      currentStudyPlan,
      proposedGraduationPlan,
      addedCourses,
      removedCourses,
      remainingCourses,
    });
  } catch (err) {
    console.error('Could not load study plan comparison:', err.message);
    return res.status(500).json({ message: 'Could not compare your current study plan with your graduation plan' });
  }
};

exports.getOne = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.studentId)) {
      return res.status(404).json({ message: 'Graduation plan not found' });
    }
    if (req.user.role === ROLES.ADVISING_STUDENT
      && String(req.user._id) !== req.params.studentId) {
      return res.status(404).json({ message: 'Graduation plan not found' });
    }

    const student = await User.findById(req.params.studentId)
      .select('_id studentId fullName role advisor')
      .lean();
    if (!student || student.role !== ROLES.ADVISING_STUDENT) {
      return res.status(404).json({ message: 'Graduation plan not found' });
    }

    const planQuery = { student: student._id };
    if (req.user.role === ROLES.ADVISOR) {
      if (String(student.advisor) !== String(req.user._id)) {
        return res.status(404).json({ message: 'Graduation plan not found' });
      }
      planQuery.advisor = req.user._id;
    } else if (req.user.role === ROLES.ADVISING_STUDENT) {
      planQuery.status = 'Accepted';
      planQuery['coordinatorDecision.decision'] = 'Accepted';
    } else {
      planQuery.status = { $in: ['Submitted', 'Accepted'] };
    }

    const plan = await GraduationPlan.findOne(planQuery).lean();
    if (!plan) return res.status(404).json({ message: 'Graduation plan not found' });

    // The next three terms, which a plan must fit in to be accepted (same rule as the decision).
    // Display only: if it cannot be worked out, the plan is still returned without it.
    let oneYearWindow = null;
    try {
      const calendarTerms = await Term.find().select('name academicYear termStart termEnd').lean();
      oneYearWindow = {
        terms: futureTerms(calendarTerms, new Date(), 3).map(({ name, academicYear }) => ({ name, academicYear })),
        fits: graduationPlanFitsOneYear(plan, calendarTerms),
      };
    } catch (windowError) {
      console.error('Could not work out the one-year window:', windowError.message);
    }

    return res.json({
      student: {
        id: student._id,
        fullName: student.fullName,
        studentId: student.studentId,
      },
      plan,
      oneYearWindow,
    });
  } catch (err) {
    console.error('Could not load graduation plan:', err.message);
    return res.status(500).json({ message: 'Could not load graduation plan' });
  }
};

// Req 103: the Advisor builds the plan. Creating one starts a private draft that lists the next
// Winter, Spring and Summer terms (with the student's credit-hour limits) and every remaining
// required course unassigned; the Advisor then places each course in a term.
async function createForStudent(student, advisorId, calendarTerms, now) {
  const existingPlan = await GraduationPlan.findOne({ student: student._id })
    .select('advisor status')
    .lean();
  if (existingPlan) {
    throw new GraduationPlanError(String(existingPlan.advisor) === String(advisorId)
      ? 'This student already has a graduation plan. Edit or delete the draft instead.'
      : 'A graduation plan already exists but is not available to this advisor.');
  }

  const [history, courses, draft, approvedExamRequest, exitExamDecision] = await Promise.all([
    loadHistory(student),
    Course.find({ faculty: student.faculty, majors: student.major })
      .select('code name type creditHours prerequisites offeringSeason')
      .lean(),
    AdvisingScheduleDraft.findOne({ student: student._id }).select('term approvedExtraHours').lean(),
    ExitExamRequest.findOne({ student: student._id, status: 'Approved' })
      .select('courseCode reason')
      .lean(),
    ExitExamDecision.findOne({ student: student._id }).select('courseCode decision').lean(),
  ]);
  const { standardAllowance, allowance } = calculateCreditHourAllowances(student);
  const baseLimit = allowance ?? standardAllowance;
  if (!Number.isFinite(baseLimit) || baseLimit < 1) {
    throw new GraduationPlanError('A valid standard credit-hour limit is not configured for this student.');
  }
  const onProbation = standardAllowance != null && allowance != null && allowance < standardAllowance;
  const terms = futureTerms(calendarTerms, now, 3).map((term) => {
    const draftTermMatches = Boolean(draft?.term) && String(draft.term) === String(term._id || '');
    const approvedExtraHours = !onProbation && draftTermMatches ? Number(draft?.approvedExtraHours || 0) : 0;
    return {
      name: term.name,
      academicYear: term.academicYear,
      creditHourLimit: baseLimit + approvedExtraHours,
      approvedExtraHours,
      creditHours: 0,
      courses: [],
    };
  });

  const catalogByCode = new Map(courses.map((course) => [course.code, course]));
  const currentCodes = new Set(history.currentCourses.map((course) => course.code));
  const passedExamCode = history.exitExamSubstitution?.decision === 'Passed'
    ? history.exitExamSubstitution.courseCode
    : null;
  const remaining = history.remainingCourses.filter((course) => course.code !== passedExamCode);
  const conditionalPrerequisites = new Set();
  const unassignedCourses = remaining.map((course) => {
    const catalogCourse = catalogByCode.get(course.code);
    const prerequisites = catalogCourse?.prerequisites || course.prerequisites || [];
    prerequisites.filter((code) => currentCodes.has(code)).forEach((code) => conditionalPrerequisites.add(code));
    return {
      code: course.code,
      name: course.name || catalogCourse?.name || course.code,
      reason: '',
      creditHours: course.creditHours ?? catalogCourse?.creditHours,
      prerequisites,
      offeringSeasons: catalogCourse?.offeringSeason?.length ? catalogCourse.offeringSeason : course.offeringSeason || [],
    };
  });
  const approvedExamCode = history.failedCourses.length === 1
    && approvedExamRequest?.courseCode === history.failedCourses[0].code
    && exitExamDecision?.decision !== 'Failed'
    && remaining.some((course) => course.code === approvedExamRequest.courseCode)
    ? approvedExamRequest.courseCode
    : null;
  const assumptions = conditionalPrerequisites.size
    ? [`Assumes current courses ${[...conditionalPrerequisites].sort().join(', ')} are passed before the planned terms that depend on them.`]
    : [];

  return GraduationPlan.findOneAndUpdate(
    { student: student._id, advisor: advisorId, status: { $nin: LOCKED_PLAN_STATUSES } },
    {
      $set: {
        advisor: advisorId,
        status: 'Draft',
        terms,
        unassignedCourses,
        assumptions,
        exitExamSubstitution: approvedExamCode
          ? { courseCode: approvedExamCode, decision: 'Approved' }
          : history.exitExamSubstitution || { courseCode: null, decision: null },
        totalCreditHours: 0,
        remainingCourseCount: unassignedCourses.length,
        coordinatorDecision: { decision: null, responseNote: '', reviewedBy: null, reviewedAt: null },
        generatedAt: now,
      },
    },
    { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
  ).lean();
}

exports.createOne = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.studentId)) {
      return res.status(404).json({ message: 'Assigned student not found' });
    }
    const student = await User.findOne({
      _id: req.params.studentId,
      advisor: req.user._id,
      role: { $in: STUDENT_ROLES },
    }).select(STUDENT_FIELDS).lean();
    if (!student) return res.status(404).json({ message: 'Assigned student not found' });
    const calendarTerms = await Term.find().select('name academicYear termStart termEnd').lean();
    const plan = await createForStudent(student, req.user._id, calendarTerms, new Date());
    return res.status(201).json({ message: 'Graduation plan created as a private draft.', plan });
  } catch (err) {
    if (err instanceof GraduationPlanError) {
      return res.status(409).json({ message: err.message, blockers: err.blockers });
    }
    console.error('Could not create graduation plan:', err.message);
    return res.status(500).json({ message: 'Could not create graduation plan' });
  }
};

function graduationTermKey(term) {
  return `${term.academicYear}:${term.name}`;
}

async function validatePlanSubmission(student, plan) {
  const [history, approvedRequest, exitExamDecision, calendarTerms] = await Promise.all([
    loadHistory(student),
    ExitExamRequest.findOne({ student: student._id, status: 'Approved' }).lean(),
    ExitExamDecision.findOne({ student: student._id }).select('courseCode decision').lean(),
    Term.find().select('name academicYear termStart termEnd').lean(),
  ]);
  const remainingCodes = new Set(history.remainingCourses.map((course) => course.code));
  const plannedCourses = (plan.terms || []).flatMap((term) => term.courses || []);
  const plannedCodes = plannedCourses.map((course) => course.code);
  if (new Set(plannedCodes).size !== plannedCodes.length) {
    throw new GraduationPlanError('A course may only be assigned to one planned term.');
  }

  const unexpectedCourses = plannedCodes.filter((code) => !remainingCodes.has(code));
  if (unexpectedCourses.length) {
    throw new GraduationPlanError(
      `Delete the draft and create it again, because ${unexpectedCourses[0]} is no longer a remaining course.`
    );
  }

  const unassignedCourses = (plan.unassignedCourses || []).filter((course) => remainingCodes.has(course.code));
  if (unassignedCourses.length > 1) {
    throw new GraduationPlanError('Only one failed course may remain unassigned for an approved exit-exam request.');
  }
  const missingCodes = [...remainingCodes].filter((code) => !plannedCodes.includes(code));
  const approvedException = unassignedCourses.length === 1
    && missingCodes.length === 1
    && missingCodes[0] === unassignedCourses[0].code
    && history.failedCourses.length === 1
    && history.failedCourses[0].code === unassignedCourses[0].code
    && approvedRequest?.courseCode === unassignedCourses[0].code
    && !(exitExamDecision?.courseCode === unassignedCourses[0].code && exitExamDecision.decision === 'Failed');
  if (missingCodes.length && !approvedException) {
    throw new GraduationPlanError(
      `Assign every remaining course before submission. ${missingCodes[0]} is not assigned to a term.`,
      missingCodes.map((courseCode) => ({ courseCode }))
    );
  }
  if (unassignedCourses.length && !approvedException) {
    throw new GraduationPlanError('The unassigned failed course requires an approved exit-exam request.');
  }

  // Req 107: every course goes in the next Winter, Spring or Summer term.
  const upcomingKeys = new Set(futureTerms(calendarTerms, new Date(), 3).map(graduationTermKey));
  const outdatedTerms = (plan.terms || []).filter((term) =>
    term.courses?.length && !upcomingKeys.has(graduationTermKey(term))
  );
  if (outdatedTerms.length) {
    throw new GraduationPlanError(
      'Every planned course must be assigned to the next Winter, Spring or Summer term.'
    );
  }
}

async function decideExitExamRequest(req, res) {
  const decision = req.body?.exitExamRequestDecision || {};
  const requestId = String(decision.requestId || '').trim();
  const status = String(decision.status || '').trim();
  const responseNote = String(decision.responseNote || '').trim();
  if (!mongoose.Types.ObjectId.isValid(requestId)) {
    return res.status(400).json({ message: 'Choose a valid exit-exam request.' });
  }
  if (!['Approved', 'Rejected'].includes(status) || responseNote.length < 3 || responseNote.length > 1000) {
    return res.status(400).json({ message: 'Choose Approve or Reject and provide a response note (3–1000 characters).' });
  }

  const request = await ExitExamRequest.findOneAndUpdate(
    { _id: requestId, student: req.params.studentId, status: 'Pending' },
    {
      $set: { status, responseNote, reviewedBy: req.user._id, reviewedAt: new Date() },
      $push: { history: { status, by: req.user._id, note: responseNote, at: new Date() } },
    },
    { new: true, runValidators: true }
  ).lean();
  if (!request) {
    return res.status(409).json({ message: 'This pending exit-exam request was not found or was already decided.' });
  }
  if (status === 'Approved') {
    await GraduationPlan.findOneAndUpdate(
      {
        student: request.student,
        status: 'Draft',
        'unassignedCourses.code': request.courseCode,
      },
      {
        $set: {
          exitExamSubstitution: { courseCode: request.courseCode, decision: 'Approved' },
        },
      },
      { new: true, runValidators: true }
    );
  }
  try {
    const student = await User.findById(request.student).select('_id role').lean();
    await notifyGraduationOrExitExamDecision(student, {
      decisionType: 'exit_exam', decision: status, note: responseNote,
      recordStudentId: request.student,
    });
  } catch (error) {
    console.error('Could not notify the student of the exit-exam decision:', error.message);
  }
  return res.json({ message: `Exit-exam request ${status.toLowerCase()}.`, request });
}

function graduationPlanFitsOneYear(plan, calendarTerms, now = new Date()) {
  const allowedTerms = new Set(futureTerms(calendarTerms, now, 3).map(graduationTermKey));
  return (plan.terms || []).every((term) =>
    !term.courses?.length || allowedTerms.has(graduationTermKey(term))
  );
}

async function decideGraduationPlan(req, res) {
  if (!mongoose.Types.ObjectId.isValid(req.params.studentId)) {
    return res.status(404).json({ message: 'Graduation plan not found' });
  }
  const decision = req.body?.graduationPlanDecision || {};
  const status = String(decision.status || '').trim();
  const responseNote = String(decision.responseNote || '').trim();
  if (!['Accepted', 'Rejected'].includes(status)
    || responseNote.length < 3 || responseNote.length > 1000) {
    return res.status(400).json({
      message: 'Choose Accept or Reject and provide a response note (3–1000 characters).',
    });
  }

  const plan = await GraduationPlan.findOne({
    student: req.params.studentId,
    status: 'Submitted',
  }).lean();
  if (!plan) {
    return res.status(409).json({ message: 'This submitted graduation plan was not found or was already decided.' });
  }
  if (status === 'Accepted') {
    const calendarTerms = await Term.find().select('name academicYear termStart termEnd').lean();
    if (!graduationPlanFitsOneYear(plan, calendarTerms)) {
      return res.status(400).json({
        message: 'This plan extends beyond the next year and cannot be accepted as confirming completion within one year.',
      });
    }
  }

  const updatedPlan = await GraduationPlan.findOneAndUpdate(
    { student: req.params.studentId, status: 'Submitted' },
    {
      $set: {
        status: status === 'Accepted' ? 'Accepted' : 'Draft',
        coordinatorDecision: {
          decision: status,
          responseNote,
          reviewedBy: req.user._id,
          reviewedAt: new Date(),
        },
      },
    },
    { new: true, runValidators: true }
  ).lean();
  if (!updatedPlan) {
    return res.status(409).json({ message: 'This submitted graduation plan was already decided.' });
  }
  try {
    const student = await User.findById(updatedPlan.student).select('_id role').lean();
    await notifyGraduationOrExitExamDecision(student, {
      decisionType: 'graduation_plan', decision: status, note: responseNote,
      recordStudentId: updatedPlan.student,
    });
  } catch (error) {
    console.error('Could not notify the student of the graduation-plan decision:', error.message);
  }
  return res.json({
    message: status === 'Accepted'
      ? 'Graduation plan accepted. The student can complete the remaining requirements within one year.'
      : 'Graduation plan rejected and returned to its creating Advisor as a private draft.',
    plan: updatedPlan,
  });
}

exports.updateOne = async (req, res) => {
  try {
    if (req.user.role === ROLES.COORDINATOR) {
      if (req.body?.graduationPlanDecision) return await decideGraduationPlan(req, res);
      return await decideExitExamRequest(req, res);
    }
    if (!mongoose.Types.ObjectId.isValid(req.params.studentId)) {
      return res.status(404).json({ message: 'Assigned student not found' });
    }
    const student = await User.findOne({
      _id: req.params.studentId,
      advisor: req.user._id,
      role: { $in: STUDENT_ROLES },
    }).select(STUDENT_FIELDS).lean();
    if (!student) return res.status(404).json({ message: 'Assigned student not found' });

    const existingPlan = await GraduationPlan.findOne({ student: student._id }).lean();
    if (existingPlan && String(existingPlan.advisor) !== String(req.user._id)) {
      return res.status(404).json({ message: 'Graduation plan not found' });
    }
    if (!existingPlan) return res.status(404).json({ message: 'Graduation plan not found' });
    if (LOCKED_PLAN_STATUSES.includes(existingPlan.status)) {
      return res.status(409).json({
        message: existingPlan.status === 'Submitted'
          ? 'A submitted graduation plan cannot be updated.'
          : 'An accepted graduation plan cannot be updated.',
      });
    }

    const nextStatus = req.body?.status === undefined ? existingPlan.status || 'Draft' : String(req.body.status).trim();
    if (nextStatus && !['Draft', 'Submitted'].includes(nextStatus)) {
      return res.status(400).json({ message: 'Graduation plan status must be Draft or Submitted.' });
    }

    const update = {
      status: nextStatus,
      updatedAt: new Date(),
    };
    let assignments = req.body?.assignments;
    if (assignments === undefined && req.body?.terms !== undefined) {
      if (!Array.isArray(req.body.terms) || req.body.terms.some((term) =>
        !term || typeof term.name !== 'string' || typeof term.academicYear !== 'string'
        || !Array.isArray(term.courses)
        || term.courses.some((course) => !course || typeof course.code !== 'string')
      )) {
        return res.status(400).json({ message: 'Plan terms must be a list.' });
      }
      assignments = req.body.terms.flatMap((term) => (term.courses || []).map((course) => ({
        courseCode: course.code,
        termKey: `${term.academicYear}:${term.name}`,
      })));
    }
    if (assignments !== undefined) {
      const catalogCourses = await Course.find({ faculty: student.faculty, majors: student.major })
        .select('code name creditHours prerequisites offeringSeason')
        .lean();
      const revisedPlan = reassignGraduationPlan({
        plan: existingPlan,
        assignments,
        catalogCourses,
      });
      update.terms = revisedPlan.terms;
      update.unassignedCourses = revisedPlan.unassignedCourses;
      update.exitExamSubstitution = revisedPlan.exitExamSubstitution;
      update.assumptions = revisedPlan.assumptions;
      update.totalCreditHours = revisedPlan.totalCreditHours;
      update.remainingCourseCount = revisedPlan.remainingCourseCount;
    }

    if (nextStatus === 'Submitted') {
      await validatePlanSubmission(student, { ...existingPlan, ...update });
      update.submittedAt = new Date();
      update.coordinatorDecision = { decision: null, responseNote: '', reviewedBy: null, reviewedAt: null };
    }

    const updatedPlan = await GraduationPlan.findOneAndUpdate(
      { student: student._id, advisor: req.user._id, status: { $nin: LOCKED_PLAN_STATUSES } },
      {
        $set: update,
      },
      { new: true, runValidators: true }
    ).lean();
    if (!updatedPlan) {
      return res.status(409).json({ message: 'A submitted graduation plan cannot be updated.' });
    }

    if (nextStatus === 'Submitted') {
      await notifyCoordinators('graduation_plan', student, { entityId: updatedPlan._id });
    }
    return res.json({
      message: nextStatus === 'Submitted'
        ? 'Graduation plan submitted and is awaiting the Coordinator’s decision.'
        : 'Graduation plan updated.',
      plan: updatedPlan,
    });
  } catch (err) {
    if (err instanceof GraduationPlanError) {
      return res.status(400).json({ message: err.message, blockers: err.blockers });
    }
    console.error('Could not update graduation plan:', err.message);
    return res.status(500).json({ message: 'Could not update graduation plan' });
  }
};

exports.deleteOne = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.studentId)) {
      return res.status(404).json({ message: 'Graduation plan not found' });
    }
    const student = await User.findOne({
      _id: req.params.studentId,
      advisor: req.user._id,
      role: { $in: STUDENT_ROLES },
    }).select('_id').lean();
    if (!student) return res.status(404).json({ message: 'Graduation plan not found' });

    const plan = await GraduationPlan.findOne({
      student: student._id,
      advisor: req.user._id,
    }).select('status').lean();
    if (!plan) return res.status(404).json({ message: 'Graduation plan not found' });
    if (LOCKED_PLAN_STATUSES.includes(plan.status)) {
      return res.status(409).json({
        message: plan.status === 'Submitted'
          ? 'A submitted graduation plan cannot be deleted.'
          : 'An accepted graduation plan cannot be deleted.',
      });
    }

    const deletedPlan = await GraduationPlan.findOneAndDelete({
      student: student._id,
      advisor: req.user._id,
      status: { $nin: LOCKED_PLAN_STATUSES },
    }).lean();
    if (!deletedPlan) {
      return res.status(409).json({ message: 'A submitted graduation plan cannot be deleted.' });
    }
    return res.json({ message: 'Private graduation-plan draft deleted.' });
  } catch (err) {
    console.error('Could not delete graduation-plan draft:', err.message);
    return res.status(500).json({ message: 'Could not delete graduation-plan draft' });
  }
};

// Plans are no longer regenerated, so an exit-exam result updates the draft itself. A passed exam
// covers the failed course, which leaves the plan; after a failed exam the Advisor must place it.
async function applyExitExamResultToDraft(student, advisorId, courseCode, decision) {
  try {
    const plan = await GraduationPlan.findOne({ student: student._id, advisor: advisorId, status: 'Draft' }).lean();
    if (!plan) return;
    if (decision === 'Passed') {
      const terms = (plan.terms || []).map((term) => {
        const courses = (term.courses || []).filter((course) => course.code !== courseCode);
        return { ...term, courses, creditHours: courses.reduce((total, course) => total + course.creditHours, 0) };
      });
      const unassignedCourses = (plan.unassignedCourses || []).filter((course) => course.code !== courseCode);
      await GraduationPlan.findOneAndUpdate(
        { _id: plan._id, status: 'Draft' },
        { $set: {
          terms,
          unassignedCourses,
          exitExamSubstitution: { courseCode, decision: 'Passed' },
          totalCreditHours: terms.reduce((total, term) => total + term.creditHours, 0),
          remainingCourseCount: terms.reduce((total, term) => total + term.courses.length, 0) + unassignedCourses.length,
          assumptions: [...(plan.assumptions || []), `A passed exit exam covers ${courseCode}.`],
        } },
        { new: true, runValidators: true }
      );
    } else if (plan.exitExamSubstitution?.courseCode === courseCode) {
      await GraduationPlan.findOneAndUpdate(
        { _id: plan._id, status: 'Draft' },
        { $set: { exitExamSubstitution: { courseCode: null, decision: null } } },
        { new: true, runValidators: true }
      );
    }
  } catch (error) {
    console.error('Could not update the draft plan after the exit-exam result:', error.message);
  }
}

exports.recordExitExamDecision = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.studentId)) {
      return res.status(404).json({ message: 'Assigned advising student not found' });
    }
    const student = await User.findOne({
      _id: req.params.studentId,
      advisor: req.user._id,
      role: ROLES.ADVISING_STUDENT,
    }).select(STUDENT_FIELDS).lean();
    if (!student) return res.status(404).json({ message: 'Assigned advising student not found' });

    const courseCode = String(req.body?.courseCode || '').trim();
    const history = await loadHistory(student);
    if (req.body?.action === 'request') {
      const reason = String(req.body?.reason || '').trim();
      if (history.failedCourses.length !== 1 || history.failedCourses[0].code !== courseCode) {
        return res.status(400).json({ message: 'An exit-exam request is allowed only for the student’s sole remaining failed course.' });
      }
      if (reason.length < 10 || reason.length > 1000) {
        return res.status(400).json({ message: 'Explain why the course cannot be placed in the draft plan (10–1000 characters).' });
      }
      const plan = await GraduationPlan.findOne({
        student: student._id,
        advisor: req.user._id,
        status: 'Draft',
      }).select('unassignedCourses').lean();
      if (!plan || plan.unassignedCourses?.length !== 1
        || plan.unassignedCourses[0].code !== courseCode) {
        return res.status(400).json({
          message: 'The course must be the only course left without a term in the draft plan.',
        });
      }

      const currentRequest = await ExitExamRequest.findOne({ student: student._id }).lean();
      if (currentRequest && ['Pending', 'Approved'].includes(currentRequest.status)) {
        return res.status(409).json({
          message: currentRequest.status === 'Pending'
            ? 'An exit-exam request is already awaiting the Coordinator’s decision.'
            : 'This failed course already has an approved exit-exam request.',
        });
      }
      if (currentRequest?.status === 'Rejected') {
        return res.status(409).json({
          message: 'The Coordinator rejected this request. Assign the course to a valid term instead of resubmitting.',
        });
      }
      const request = await ExitExamRequest.findOneAndUpdate(
        { student: student._id },
        {
          $set: {
            advisor: req.user._id,
            courseCode,
            reason,
            status: 'Pending',
            responseNote: '',
            reviewedBy: null,
            reviewedAt: null,
          },
          $push: { history: { status: 'Pending', by: req.user._id, note: reason, at: new Date() } },
          $setOnInsert: { student: student._id },
        },
        { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
      ).lean();
      await notifyCoordinators('exit_exam', student, { entityId: request._id, detail: courseCode });
      return res.status(201).json({
        message: 'Exit-exam request submitted to the Coordinator.',
        exitExamRequest: request,
      });
    }

    const decision = String(req.body?.decision || '').trim();
    const note = String(req.body?.note || '').trim();
    if (!courseCode || !['Passed', 'Failed'].includes(decision)) {
      return res.status(400).json({ message: 'Choose a failed course and record Passed or Failed for its exit exam.' });
    }

    if (!history.failedCourses.some((course) => course.code === courseCode)) {
      return res.status(400).json({ message: 'An exit exam can only cover one unresolved failed course.' });
    }
    const approvedRequest = await ExitExamRequest.findOne({
      student: student._id,
      courseCode,
      status: 'Approved',
    }).lean();
    if (!approvedRequest) {
      return res.status(409).json({ message: 'The Coordinator must approve the exit-exam request before an exam result can be recorded.' });
    }
    const existing = await ExitExamDecision.findOne({ student: student._id }).lean();
    if (existing && existing.courseCode !== courseCode) {
      return res.status(409).json({ message: `The recorded exit exam covers ${existing.courseCode}; only one failed course can be covered.` });
    }
    const examDecision = await ExitExamDecision.findOneAndUpdate(
      { student: student._id },
      {
        $set: {
          courseCode,
          decision,
          decidedBy: req.user._id,
          note,
          decidedAt: new Date(),
        },
      },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    ).lean();
    await applyExitExamResultToDraft(student, req.user._id, courseCode, decision);
    await notifyGraduationOrExitExamDecision(student, {
      decisionType: 'exit_exam',
      decision,
      note: [courseCode, note].filter(Boolean).join(' — '),
      recordStudentId: student._id,
    });
    return res.json({
      message: `Exit-exam decision for ${courseCode} recorded and student notified.`,
      exitExamDecision: examDecision,
    });
  } catch (err) {
    console.error('Could not record exit-exam decision:', err.message);
    return res.status(500).json({ message: 'Could not record exit-exam decision' });
  }
};
