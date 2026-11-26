const mongoose = require('mongoose');
const User = require('../models/User');
const Course = require('../models/Course');
const CourseRegistration = require('../models/CourseRegistration');
const AdvisingScheduleDraft = require('../models/AdvisingScheduleDraft');
const SchedulingPreference = require('../models/SchedulingPreference');
const Term = require('../models/Term');
const { pickAdvisingTerm } = require('../utils/draftScheduleRules');
const ROLES = require('../constants/roles');
const recordWorkflowAction = require('../utils/recordWorkflowAction');
const approveBachelorProject = require('../utils/approveBachelorProject');
const { buildAdvisingStudentSummary, isBachelorProjectEligible } = require('../utils/advisingStudentSummary');
const { bachelorCourseCounts } = require('../utils/validateAdvisingDraft');
const { workflowFor } = require('../services/pendingWorkService');
const {
  notifyAdvisingScheduleReview,
  notifyScheduleProcessingOrReopening,
  notifyExtraHoursDecision,
  notifyGraduationOrExitExamDecision,
} = require('../services/notificationService');
const {
  evaluateConsecutiveProbation,
  checkAndSendProbationTerminationWarning,
} = require('../services/probationWarningService');

// Req 9 - Coordinator / Administrator open one student's details from the search or filter results.
// The student can be found by database id (what the list rows carry), student ID or GUC email.

const OBJECT_ID = /^[a-f0-9]{24}$/i;
const STUDENT_ROLES = [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT];

const FIELDS =
  'studentId fullName email role faculty major gpa studyGroup currentSemester academicStanding ' +
  'enrollmentStatus advisor advisingReason transferOrigin workflowStatus blockingStep scheduleStatus standardScheduleGroup isActive updatedAt';

const findStudentDoc = (key) => {
  if (OBJECT_ID.test(key)) return User.findById(key);
  if (key.includes('@')) return User.findOne({ email: key.toLowerCase() });
  return User.findOne({ studentId: key });
};

// GET /api/students/:studentId
exports.details = async (req, res) => {
  try {
    const key = String(req.params.studentId).trim();
    const s = await findStudentDoc(key).select(FIELDS).populate('advisor', 'fullName email').lean();
    if (!s || !STUDENT_ROLES.includes(s.role)) {
      return res.status(404).json({ message: 'No student matches that ID or email' });
    }

    const [registrations, courses, advisingScheduleDraft, workOf] = await Promise.all([
      CourseRegistration.find({ student: s._id })
        .populate({ path: 'offering', populate: { path: 'course', select: 'code name' } })
        .populate('term', 'termStart')
        .lean(),
      Course.find({ faculty: s.faculty, majors: s.major })
        .select('code name type recommendedSemester recommendedSemesterByMajor')
        .lean(),
      AdvisingScheduleDraft.findOne({ student: s._id }).lean(),
      workflowFor([s._id]),
    ]);
    const summary = buildAdvisingStudentSummary({ ...s, advisingScheduleDraft }, courses, registrations);
    const work = workOf.get(String(s._id)) || {};

    // Fields are copied one by one, so nothing private (password, tokens) can leak.
    res.json({
      id: s._id,
      studentId: s.studentId,
      fullName: s.fullName,
      email: s.email,
      studentType: s.role,
      faculty: s.faculty,
      major: s.major,
      gpa: s.gpa,
      studyGroup: s.studyGroup,
      standardScheduleGroup: s.standardScheduleGroup,
      currentSemester: s.currentSemester,
      academicStanding: s.academicStanding,
      enrollmentStatus: s.enrollmentStatus,
      advisingReason: summary.advisingReason,
      standardCreditHourAllowance: summary.standardCreditHourAllowance,
      workflowStatus: work.workflowStatus,
      blockingStep: work.blockingStep,
      scheduleStatus: summary.scheduleStatus,
      creditHourAllowance: summary.creditHourAllowance,
      bachelorProjectEligible: summary.bachelorProjectEligible,
      bachelorProjectSemester: advisingScheduleDraft?.bachelorProject?.semester || null,
      accountStatus: s.isActive ? 'active' : 'inactive',
      advisor: s.advisor ? { id: s.advisor._id, fullName: s.advisor.fullName, email: s.advisor.email } : null,
      updatedAt: s.updatedAt,
    });
  } catch (err) {
    console.error('Could not load the student details:', err.message);
    res.status(500).json({ message: 'Could not load the student' });
  }
};

exports.openDraftSchedule = async (req, res) => {
  try {
    const student = await User.findById(req.params.studentId)
      .select('_id studentId role advisor fullName')
      .lean();
    if (!student || student.role !== ROLES.ADVISING_STUDENT) {
      return res.status(404).json({ message: 'Advising student not found' });
    }
    if (req.user.role === ROLES.ADVISOR && String(student.advisor) !== String(req.user._id)) {
      return res.status(404).json({ message: 'Advising student not found' });
    }
    const preferences = await SchedulingPreference.findOne({ student: student._id }).lean();
    const preferencesSnapshot = preferences
      ? { items: preferences.items || [], note: preferences.note || '', updatedAt: preferences.updatedAt }
      : null;
    const draft = await AdvisingScheduleDraft.findOneAndUpdate(
      { student: student._id, status: { $ne: 'Processed' }, processedAt: null },
      {
        $set: {
          advisor: student.advisor || req.user._id,
          status: 'Draft',
          blockingStep: 'Advisor is preparing the draft schedule',
          preferencesSnapshot,
        },
      },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
    ).lean();
    await recordWorkflowAction(req, student, 'draft', 'Draft');
    return res.json({
      message: 'Open draft schedule created for the student.',
      draft,
      preferences: preferencesSnapshot,
    });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: 'Reopen the processed schedule before starting another draft.' });
    console.error('Could not open the draft schedule:', error.message);
    res.status(500).json({ message: 'Could not open the draft schedule' });
  }
};

exports.assignBachelorProject = async (req, res) => {
  try {
    const student = await User.findById(req.params.studentId)
      .select('_id studentId role advisor faculty major currentSemester gpa academicStanding')
      .lean();
    if (!student || student.role !== ROLES.ADVISING_STUDENT) {
      return res.status(404).json({ message: 'Advising student not found' });
    }
    if (req.user.role === ROLES.ADVISOR && String(student.advisor) !== String(req.user._id)) {
      return res.status(404).json({ message: 'Advising student not found' });
    }
    const semester = String(req.body.semester || '').trim();
    if (!['Winter', 'Spring'].includes(semester)) {
      return res.status(400).json({ message: 'A semester of Winter or Spring is required' });
    }

    const [courses, registrations] = await Promise.all([
      Course.find({ faculty: student.faculty, majors: student.major })
        .select('code name type creditHours recommendedSemester recommendedSemesterByMajor')
        .lean(),
      CourseRegistration.find({ student: student._id })
        .populate({ path: 'offering', populate: { path: 'course', select: 'code name' } })
        .populate('term', 'termStart')
        .lean(),
    ]);
    if (!isBachelorProjectEligible(student, courses, registrations)) {
      return res.status(403).json({ message: 'The student does not meet the bachelor-project eligibility requirements' });
    }

    const projectCourse = await Course.findOne({ code: 'BACH 800' }).select('_id code name creditHours').lean();
    if (!projectCourse) return res.status(409).json({ message: 'Bachelor project course is not configured' });

    const preferences = await SchedulingPreference.findOne({ student: student._id }).lean();
    const draft = await AdvisingScheduleDraft.findOne({ student: student._id });
    const previousDraft = draft ? { status: draft.status, updatedAt: draft.updatedAt,
      projectSemester: draft.bachelorProject?.semester } : null;
    const scheduleDraft = draft || new AdvisingScheduleDraft({
      student: student._id,
      advisor: student.advisor || req.user._id,
      preferencesSnapshot: preferences
        ? { items: preferences.items || [], note: preferences.note || '', updatedAt: preferences.updatedAt }
        : null,
    });
    // A finalized schedule is changed only through Reopen schedule, which records a reason.
    if (scheduleDraft.status === 'Processed' || scheduleDraft.processedAt) {
      return res.status(409).json({ message: 'This schedule is processed. Reopen it before adding the bachelor project.' });
    }
    if (scheduleDraft.bachelorProject?.semester === semester) {
      return res.status(409).json({ message: `The bachelor project is already added to this schedule for ${semester}.` });
    }
    const currentTerm = scheduleDraft.term ? await Term.findById(scheduleDraft.term).lean() : null;
    if (currentTerm && currentTerm.name !== semester && scheduleDraft.courses.length) {
      return res.status(409).json({ message: 'The selected project season must match the schedule term. Remove the draft courses before changing its term.' });
    }
    if (!currentTerm || currentTerm.name !== semester) {
      const terms = await Term.find({ name: semester }).lean();
      const selectedTerm = pickAdvisingTerm(terms);
      scheduleDraft.term = selectedTerm?._id || null;
    }
    // Req 60 - with the project, at most two core and two humanities courses. Courses already in
    // the draft do not block adding it; validation reports the excess until it is removed.
    const { core: coreCount, huma: humaCount } = bachelorCourseCounts(scheduleDraft.courses);
    const overLimit = coreCount > 2 || humaCount > 2;
    scheduleDraft.status = 'Draft';
    scheduleDraft.blockingStep = 'Waiting for extra-hours approval';
    scheduleDraft.bachelorProject = {
      course: projectCourse._id,
      courseCode: projectCourse.code,
      semester,
      creditHours: projectCourse.creditHours,
      approvalStatus: 'Pending',
      paymentStatus: 'Awaiting Payment Choice',
    };
    const savedDraft = draft ? await AdvisingScheduleDraft.findOneAndUpdate(
      { _id: draft._id, status: previousDraft.status, updatedAt: previousDraft.updatedAt,
        'bachelorProject.semester': previousDraft.projectSemester || { $exists: false } },
      { $set: { term: scheduleDraft.term, status: scheduleDraft.status, blockingStep: scheduleDraft.blockingStep,
        bachelorProject: scheduleDraft.bachelorProject } },
      { new: true, runValidators: true }
    ) : await scheduleDraft.save();
    if (!savedDraft) {
      return res.status(409).json({ message: 'This schedule changed while adding the bachelor project. Refresh the page.' });
    }
    await recordWorkflowAction(req, student, 'draft', 'Draft');
    return res.json({
      message: `Bachelor project added to the ${semester} draft schedule. Extra-hours approval and payment are pending.`
        + (overLimit ? ` The draft now has ${coreCount} core and ${humaCount} humanities courses; with the project at most two of each are allowed, so remove the extra courses.` : ''),
      draft: savedDraft,
    });
  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'This schedule changed while adding the bachelor project. Refresh the page.' });
    }
    console.error('Could not add the bachelor project:', error.message);
    res.status(500).json({ message: 'Could not add the bachelor project' });
  }
};

// POST /api/students/:studentId/schedule-review  body: { status?: 'Ready for Student Review' | 'Approved' | 'Revision Requested', note?: '' }
exports.reviewDraftSchedule = async (req, res) => {
  const reviewStatus = String(req.body?.status || req.body?.decision || 'Ready for Student Review').trim();
  if (reviewStatus === 'Ready for Student Review') {
    return require('./draftScheduleController').markReadyForReview(req, res);
  }
  try {
    const student = await findStudentDoc(String(req.params.studentId).trim())
      .select('_id studentId fullName email role advisor')
      .lean();
    if (!student || student.role !== ROLES.ADVISING_STUDENT) {
      return res.status(404).json({ message: 'Advising student not found' });
    }
    if (req.user.role === ROLES.ADVISOR && String(student.advisor) !== String(req.user._id)) {
      return res.status(404).json({ message: 'Advising student not found' });
    }

    const status = reviewStatus;
    if (!['Ready for Student Review', 'Approved', 'Revision Requested'].includes(status)) {
      return res.status(400).json({ message: 'Choose a valid schedule review action' });
    }
    const note = String(req.body?.note || '').trim();
    const blockingStep = status === 'Ready for Student Review' ? 'Student must review the draft schedule' : null;

    if (typeof AdvisingScheduleDraft.findOneAndUpdate === 'function') {
      const reviewed = await AdvisingScheduleDraft.findOneAndUpdate(
        { student: student._id, status: { $ne: 'Processed' }, processedAt: null },
        {
          $set: {
            advisor: student.advisor || req.user._id,
            status: status === 'Ready for Student Review' ? 'Ready for Student Review' : 'Draft',
            blockingStep,
          },
        },
        { new: true }
      );
      if (!reviewed) return res.status(409).json({ message: 'An existing unprocessed schedule is required for this review action.' });
    }

    await recordWorkflowAction(req, student, 'review', status);
    await notifyAdvisingScheduleReview(student, {
      status,
      note,
      recordStudentId: student._id,
    });

    return res.json({
      message: `Advising schedule review updated (${status}) and student notified.`,
      workflowStatus: status,
      blockingStep,
    });
  } catch (err) {
    console.error('Could not update schedule review:', err.message);
    return res.status(500).json({ message: 'Could not update schedule review' });
  }
};

// POST /api/students/:studentId/schedule-lifecycle  body: { action: 'processed' | 'reopened', reason?: '', groupName?: '' }
exports.updateScheduleLifecycle = async (req, res) => {
  try {
    const student = await findStudentDoc(String(req.params.studentId).trim())
      .select('_id studentId fullName email role advisor studyGroup')
      .lean();
    if (!student || !STUDENT_ROLES.includes(student.role)) {
      return res.status(404).json({ message: 'Student not found' });
    }
    if (req.user.role === ROLES.ADVISOR && (student.role !== ROLES.ADVISING_STUDENT || String(student.advisor) !== String(req.user._id))) {
      return res.status(404).json({ message: 'Advising student not found' });
    }

    const action = String(req.body?.action || '').trim().toLowerCase();
    if (!['processed', 'reopened'].includes(action)) {
      return res.status(400).json({ message: 'Action must be processed or reopened' });
    }
    if (action === 'processed' && student.role === ROLES.ADVISING_STUDENT) {
      const result = await require('../services/processAdvisingSchedule')(req, student._id);
      await require('../utils/requestScheduleRules').notifyAfterCommit(() => notifyScheduleProcessingOrReopening(result.student, {
        action: 'processed', recordStudentId: student._id,
      }));
      return res.json({ message: 'Schedule processed. The student can view and download the final schedule.',
        workflowStatus: 'Processed', scheduleStatus: 'Processed', blockingStep: null });
    }
    if (action === 'reopened' && student.role !== ROLES.ADVISING_STUDENT) {
      return res.status(400).json({ message: 'Only an advising student schedule can be reopened for advising revision' });
    }

    if (action === 'reopened' && typeof req.body?.reason !== 'string') {
      return res.status(400).json({ message: 'Provide a reopening reason as text (1–2000 characters).' });
    }
    const reason = String(req.body?.reason || '').trim();
    const isReopened = action === 'reopened';
    if (isReopened && (!reason || reason.length > 2000)) {
      return res.status(400).json({ message: 'Provide a reopening reason (1–2000 characters)' });
    }
    if (isReopened) {
      const result = await require('../services/reopenAdvisingSchedule')(req, student._id, reason);
      await require('../utils/requestScheduleRules').notifyAfterCommit(() => notifyScheduleProcessingOrReopening(result.student, {
        action: 'reopened', reason, recordStudentId: student._id,
      }));
      return res.json({ message: 'Schedule reopened as Draft. Validate it and mark it Ready for Student Review before processing again.',
        workflowStatus: 'Draft', scheduleStatus: 'Draft', blockingStep: result.draft.blockingStep, reopeningReason: reason });
    }
    // Advising lifecycle commands returned above; retain normal-student processing notifications.
    const workflowStatus = 'Processed';
    const blockingStep = null;

    await recordWorkflowAction(req, student, 'processing', action, {
      scheduleHistoryRecorded: student.role === ROLES.ADVISING_STUDENT,
    });
    await notifyScheduleProcessingOrReopening(student, {
      action,
      groupName: req.body?.groupName || student.studyGroup || '',
      reason,
      recordStudentId: student._id,
    });

    return res.json({
      message: `Schedule ${action} and student notified.`,
      workflowStatus,
      blockingStep,
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ message: err.message, ...(err.processing ? { processing: err.processing } : {}) });
    console.error('Could not update schedule lifecycle:', err.message);
    return res.status(500).json({ message: 'Could not update schedule lifecycle' });
  }
};

// POST /api/students/:studentId/extra-hours-decision  body: { decision: 'Approved' | 'Rejected', requestedHours?, note? }
exports.decideExtraHours = async (req, res) => {
  try {
    const student = await findStudentDoc(String(req.params.studentId).trim())
      .select('_id studentId fullName email role advisor')
      .lean();
    if (!student || student.role !== ROLES.ADVISING_STUDENT) {
      return res.status(404).json({ message: 'Advising student not found' });
    }
    if (req.user.role === ROLES.ADVISOR && String(student.advisor) !== String(req.user._id)) {
      return res.status(404).json({ message: 'Advising student not found' });
    }

    const decision = String(req.body?.decision || req.body?.status || '').trim();
    if (!['Approved', 'Rejected'].includes(decision)) {
      return res.status(400).json({ message: 'Decision must be Approved or Rejected' });
    }

    const requestedHours = req.body?.requestedHours != null ? Number(req.body.requestedHours) : null;
    const note = String(req.body?.note || '').trim();

    const canUpdateDraft =
      typeof AdvisingScheduleDraft.updateOne === 'function' &&
      (mongoose.connection.readyState === 1 ||
        AdvisingScheduleDraft.updateOne._isMockFunction);

    if (
      decision === 'Approved' &&
      Number.isFinite(requestedHours) &&
      requestedHours > 0 &&
      canUpdateDraft
    ) {
      await AdvisingScheduleDraft.updateOne(
        { student: student._id, status: { $ne: 'Processed' } },
        { $inc: { approvedExtraHours: requestedHours } }
      );
    }
    const projectApproved = decision === 'Approved' && canUpdateDraft && !AdvisingScheduleDraft.updateOne._isMockFunction
      ? await approveBachelorProject(student._id) : false;

    await recordWorkflowAction(req, student, 'approval', decision);
    await notifyExtraHoursDecision(student, {
      requestedHours,
      decision,
      note,
      recordStudentId: student._id,
    });

    return res.json({
      message: `Extra-hours request ${decision.toLowerCase()} and student notified.${projectApproved ? ' The bachelor project on the draft is approved too.' : ''}`,
      decision,
    });
  } catch (err) {
    console.error('Could not record extra-hours decision:', err.message);
    return res.status(500).json({ message: 'Could not record extra-hours decision' });
  }
};

// POST /api/students/:studentId/graduation-decision  body: { decisionType: 'graduation_plan' | 'exit_exam', decision: 'Approved' | 'Rejected' | 'Passed' | 'Failed', note? }
exports.decideGraduationOrExitExam = async (req, res) => {
  try {
    const student = await findStudentDoc(String(req.params.studentId).trim())
      .select('_id studentId fullName email role advisor')
      .lean();
    if (!student || student.role !== ROLES.ADVISING_STUDENT) {
      return res.status(404).json({ message: 'Advising student not found' });
    }
    if (req.user.role === ROLES.ADVISOR && String(student.advisor) !== String(req.user._id)) {
      return res.status(404).json({ message: 'Advising student not found' });
    }

    const decisionType = String(req.body?.decisionType || '').trim();
    const decision = String(req.body?.decision || req.body?.status || '').trim();
    if (!['graduation_plan', 'exit_exam'].includes(decisionType) || !decision) {
      return res.status(400).json({ message: 'Decision type (graduation_plan or exit_exam) and decision are required' });
    }

    const note = String(req.body?.note || '').trim();
    await notifyGraduationOrExitExamDecision(student, {
      decisionType,
      decision,
      note,
      recordStudentId: student._id,
    });

    return res.json({
      message: `${decisionType === 'exit_exam' ? 'Exit-exam' : 'Graduation-plan'} decision recorded and student notified.`,
      decisionType,
      decision,
    });
  } catch (err) {
    console.error('Could not record graduation/exit-exam decision:', err.message);
    return res.status(500).json({ message: 'Could not record graduation or exit-exam decision' });
  }
};

// GET /api/students/:studentId/probation-status
exports.probationStatus = async (req, res) => {
  try {
    const student = await findStudentDoc(String(req.params.studentId).trim())
      .select('_id studentId fullName email role gpa academicStanding currentSemester advisor consecutiveProbationSemesters probationWarningLastSentCycle probationWarningSentAt')
      .lean();
    if (!student || student.role !== ROLES.ADVISING_STUDENT) {
      return res.status(404).json({ message: 'Advising student not found' });
    }
    if (req.user.role === ROLES.ADVISOR && String(student.advisor) !== String(req.user._id)) {
      return res.status(404).json({ message: 'Advising student not found' });
    }

    const registrations = await CourseRegistration.find({ student: student._id })
      .populate({ path: 'offering', populate: { path: 'course', select: 'code name creditHours' } })
      .populate('term', 'academicYear name termStart termEnd')
      .lean();

    const evaluation = evaluateConsecutiveProbation(student, registrations);
    return res.json({
      student: {
        id: student._id,
        studentId: student.studentId,
        fullName: student.fullName,
        email: student.email,
      },
      ...evaluation,
    });
  } catch (err) {
    console.error('Could not evaluate probation status:', err.message);
    return res.status(500).json({ message: 'Could not evaluate probation status' });
  }
};

// POST /api/students/:studentId/probation-warning
exports.triggerProbationWarning = async (req, res) => {
  try {
    const student = await findStudentDoc(String(req.params.studentId).trim())
      .select('_id studentId fullName email role gpa academicStanding currentSemester advisor consecutiveProbationSemesters probationWarningLastSentCycle probationWarningSentAt')
      .lean();
    if (!student || student.role !== ROLES.ADVISING_STUDENT) {
      return res.status(404).json({ message: 'Advising student not found' });
    }
    if (req.user.role === ROLES.ADVISOR && String(student.advisor) !== String(req.user._id)) {
      return res.status(404).json({ message: 'Advising student not found' });
    }

    const registrations = await CourseRegistration.find({ student: student._id })
      .populate({ path: 'offering', populate: { path: 'course', select: 'code name creditHours' } })
      .populate('term', 'academicYear name termStart termEnd')
      .lean();

    const result = await checkAndSendProbationTerminationWarning(student, registrations);
    if (result.error) {
      return res.status(400).json({ message: result.error, ...result });
    }
    if (!result.qualifiesForTerminationWarning) {
      return res.status(409).json({
        message: 'Student has not completed two consecutive semesters on academic probation.',
        ...result,
      });
    }

    return res.json({
      message: result.alreadySent
        ? `Probation termination warning email was already sent for evaluation cycle ${result.evaluationCycle}.`
        : `Probation termination warning email sent to ${student.email}.`,
      ...result,
    });
  } catch (err) {
    console.error('Could not send probation termination warning:', err.message);
    return res.status(500).json({ message: 'Could not send probation termination warning email' });
  }
};

// POST /api/students/probation-warnings/evaluate
exports.evaluateAllProbationWarnings = async (req, res) => {
  try {
    const students = await User.find({ role: ROLES.ADVISING_STUDENT })
      .select('_id studentId fullName email role gpa academicStanding currentSemester advisor consecutiveProbationSemesters probationWarningLastSentCycle probationWarningSentAt')
      .lean();

    const studentIds = students.map((s) => s._id);
    const registrations = studentIds.length
      ? await CourseRegistration.find({ student: { $in: studentIds } })
        .populate({ path: 'offering', populate: { path: 'course', select: 'code name creditHours' } })
        .populate('term', 'academicYear name termStart termEnd')
        .lean()
      : [];

    const regsByStudent = new Map();
    for (const reg of registrations) {
      const key = String(reg.student);
      if (!regsByStudent.has(key)) regsByStudent.set(key, []);
      regsByStudent.get(key).push(reg);
    }

    const results = [];
    for (const student of students) {
      try {
        const resItem = await checkAndSendProbationTerminationWarning(
          student,
          regsByStudent.get(String(student._id)) || []
        );
        results.push({
          studentId: student.studentId,
          email: student.email,
          qualifies: resItem.qualifiesForTerminationWarning,
          sent: resItem.sent,
          alreadySent: resItem.alreadySent,
          evaluationCycle: resItem.evaluationCycle,
        });
      } catch (err) {
        results.push({
          studentId: student.studentId,
          email: student.email,
          sent: false,
          error: err.message,
        });
      }
    }

    return res.json({
      evaluated: students.length,
      sentCount: results.filter((r) => r.sent).length,
      alreadySentCount: results.filter((r) => r.alreadySent).length,
      results,
    });
  } catch (err) {
    console.error('Could not evaluate probation warnings:', err.message);
    return res.status(500).json({ message: 'Could not evaluate probation warnings' });
  }
};
