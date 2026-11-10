const User = require('../models/User');
const Course = require('../models/Course');
const CourseRegistration = require('../models/CourseRegistration');
const AdvisingScheduleDraft = require('../models/AdvisingScheduleDraft');
const SchedulingPreference = require('../models/SchedulingPreference');
const ROLES = require('../constants/roles');
const { buildAdvisingStudentSummary, isBachelorProjectEligible } = require('../utils/advisingStudentSummary');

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

    const [registrations, courses, advisingScheduleDraft] = await Promise.all([
      CourseRegistration.find({ student: s._id })
        .populate({ path: 'offering', populate: { path: 'course', select: 'code name' } })
        .populate('term', 'termStart')
        .lean(),
      Course.find({ faculty: s.faculty, majors: s.major })
        .select('code name type recommendedSemester recommendedSemesterByMajor')
        .lean(),
      AdvisingScheduleDraft.findOne({ student: s._id }).lean(),
    ]);
    const summary = buildAdvisingStudentSummary({ ...s, advisingScheduleDraft }, courses, registrations);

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
      workflowStatus: summary.workflowStatus,
      blockingStep: summary.blockingStep,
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
      { student: student._id },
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
    return res.json({
      message: 'Open draft schedule created for the student.',
      draft,
      preferences: preferencesSnapshot,
    });
  } catch (error) {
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
    const scheduleDraft = draft || new AdvisingScheduleDraft({
      student: student._id,
      advisor: student.advisor || req.user._id,
      preferencesSnapshot: preferences
        ? { items: preferences.items || [], note: preferences.note || '', updatedAt: preferences.updatedAt }
        : null,
    });
    const coreCount = scheduleDraft.courses.filter((course) => course.category === 'core').length;
    const humaCount = scheduleDraft.courses.filter((course) => course.category === 'huma').length;
    if (scheduleDraft.courses.length > 4 || coreCount > 2 || humaCount > 2) {
      return res.status(400).json({ message: 'A schedule with a bachelor project may include at most two core and two humanities courses' });
    }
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
    await scheduleDraft.save();
    return res.json({
      message: `Bachelor project added to the ${semester} draft schedule. Extra-hours approval and payment are pending.`,
      draft: scheduleDraft,
    });
  } catch (error) {
    console.error('Could not add the bachelor project:', error.message);
    res.status(500).json({ message: 'Could not add the bachelor project' });
  }
};
