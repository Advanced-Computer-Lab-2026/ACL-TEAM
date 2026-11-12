const mongoose = require('mongoose');
const User = require('../models/User');
const Course = require('../models/Course');
const CourseRegistration = require('../models/CourseRegistration');
const MandatoryCourseRemovalRequest = require('../models/MandatoryCourseRemovalRequest');
const ExitExamDecision = require('../models/ExitExamDecision');
const Term = require('../models/Term');
const ROLES = require('../constants/roles');
const { isStudentRole, numericGrade } = require('../constants/grading');
const { mandatoryCourseCandidates } = require('../utils/mandatoryCourseCandidates');

const STUDENT_ID = /^\d{2}-\d{5}$/;
const OBJECT_ID = /^[a-f\d]{24}$/i;

function termLabel(term) {
  return term ? `${term.name} ${term.academicYear}` : 'Term not recorded';
}

function courseFromRegistration(registration) {
  const course = registration.offering?.course;
  if (!course) return null;
  const term = registration.term;
  return {
    registrationId: registration._id,
    code: course.code,
    name: course.name,
    creditHours: course.creditHours,
    term: termLabel(term),
    termStart: term?.termStart || null,
    result: registration.academicResult || null,
    grade: registration.grade || null,
    numericGrade: numericGrade(registration.grade),
  };
}

// Same current-term lookup as currentTerm() in scheduleSwapController.js.
function findCurrentTerm(now) {
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  return Term.findOne({ termStart: { $lte: now }, $or: [{ termEnd: { $gte: now } }, { termEnd: today }] })
    .sort({ termStart: -1 })
    .lean();
}

// A passed course counts as completed only if its term ended before the current term started.
// Between terms (no current term) the term must simply have ended already.
function completedRegistration(registration, currentTerm, now) {
  const termEnd = registration.term?.termEnd;
  if (registration.academicResult !== 'passed' || !termEnd) return false;
  const cutoff = currentTerm?.termStart ? new Date(currentTerm.termStart) : now;
  return new Date(termEnd) < cutoff;
}

function activeRegistration(registration, now) {
  const term = registration.term;
  return registration.status === 'registered'
    && !registration.academicResult
    && term?.termStart
    && term?.termEnd
    && new Date(term.termStart) <= now
    && new Date(term.termEnd) >= now;
}

function mostRecentUnresolvedOutcome(registrations, passedCodes, removedCodes) {
  const latestByCode = new Map();
  for (const registration of registrations) {
    const course = registration.offering?.course;
    const result = registration.academicResult;
    if (!course || !['failed', 'unattended'].includes(result)) continue;

    const previous = latestByCode.get(course.code);
    const timestamp = new Date(
      registration.term?.termStart || registration.updatedAt || registration.createdAt || 0
    ).getTime();
    if (!previous || timestamp >= previous.timestamp) {
      latestByCode.set(course.code, { registration, timestamp });
    }
    if (registration.removalApproval?.approved) removedCodes.add(course.code);
  }

  return [...latestByCode.entries()]
    .filter(([code]) => !passedCodes.has(code) && !removedCodes.has(code))
    .map(([, value]) => value.registration);
}

async function loadHistory(student) {
  const now = new Date();
  const [registrations, courses, currentTerm, approvedRemovals, exitExamDecision] = await Promise.all([
    CourseRegistration.find({ student: student._id })
      .populate({ path: 'offering', populate: { path: 'course' } })
      .populate('term', 'academicYear name termStart termEnd')
      .lean(),
    student.faculty && student.major
      ? Course.find({ faculty: student.faculty, majors: student.major })
        .select('code name creditHours prerequisites offeringSeason type')
        .lean()
      : Promise.resolve([]),
    findCurrentTerm(now),
    MandatoryCourseRemovalRequest.find({ student: student._id, status: 'Approved' })
      .select('courseCode')
      .lean(),
    ExitExamDecision.findOne({ student: student._id }).select('courseCode decision').lean(),
  ]);

  const currentRegistrations = registrations.filter((registration) => activeRegistration(registration, now));
  const completedRegistrations = registrations.filter((registration) =>
    completedRegistration(registration, currentTerm, now)
  );
  const passedCodes = new Set(completedRegistrations
    .map((registration) => registration.offering?.course?.code)
    .filter(Boolean));
  const currentCodes = new Set(currentRegistrations.map((registration) => registration.offering?.course?.code).filter(Boolean));
  const removedCodes = new Set(registrations
    .filter((registration) => registration.removalApproval?.approved)
    .map((registration) => registration.offering?.course?.code)
    .filter(Boolean));
  approvedRemovals.forEach(({ courseCode }) => removedCodes.add(courseCode));
  const unresolvedOutcomes = mostRecentUnresolvedOutcome(registrations, passedCodes, removedCodes);
  const exitExamSubstitution = exitExamDecision?.decision === 'Passed'
    && !passedCodes.has(exitExamDecision.courseCode)
    && !currentCodes.has(exitExamDecision.courseCode)
    && unresolvedOutcomes.some((registration) =>
      registration.offering?.course?.code === exitExamDecision.courseCode
      && registration.academicResult === 'failed'
    )
    ? { courseCode: exitExamDecision.courseCode, decision: exitExamDecision.decision }
    : null;
  if (exitExamSubstitution) removedCodes.add(exitExamSubstitution.courseCode);

  const completedCourses = completedRegistrations
    .map(courseFromRegistration)
    .filter(Boolean);
  const currentCourses = currentRegistrations.map(courseFromRegistration).filter(Boolean);
  const completedHours = [...new Map(
    completedCourses.map((course) => [course.code, course.creditHours || 0])
  ).values()].reduce((sum, hours) => sum + hours, 0);

  const remainingCourses = courses
    .filter((course) => course.type !== 'elective')
    .filter((course) => !passedCodes.has(course.code) && !currentCodes.has(course.code) && !removedCodes.has(course.code))
    .map((course) => ({
      code: course.code,
      name: course.name,
      creditHours: course.creditHours,
      prerequisites: course.prerequisites || [],
      offeringSeason: course.offeringSeason || [],
    }))
    .sort((a, b) => a.code.localeCompare(b.code));
  const failedCourses = unresolvedOutcomes
    .filter((registration) =>
      registration.academicResult === 'failed'
      && !currentCodes.has(registration.offering?.course?.code)
      && registration.offering?.course?.code !== exitExamSubstitution?.courseCode
    )
    .map((registration) => ({
      code: registration.offering.course.code,
      name: registration.offering.course.name,
    }))
    .sort((a, b) => a.code.localeCompare(b.code));

  const electiveOptions = courses.filter((course) => course.type === 'elective');

  const advisor = student.advisor && typeof student.advisor === 'object'
    ? { id: student.advisor._id, fullName: student.advisor.fullName, email: student.advisor.email }
    : null;

  return {
    student: {
      id: student._id,
      studentId: student.studentId,
      fullName: student.fullName,
      advisor,
      major: student.major || null,
      gpa: Number.isFinite(student.gpa) ? student.gpa : null,
      completedHours,
      currentSemester: student.currentSemester || null,
    },
    completedCourses,
    currentCourses,
    remainingCourses,
    failedCourses,
    exitExamSubstitution,
    electiveOptions: electiveOptions
      .map((course) => ({
        code: course.code,
        name: course.name,
        creditHours: course.creditHours,
        prerequisites: course.prerequisites || [],
        offeringSeason: course.offeringSeason || [],
      }))
      .sort((a, b) => a.code.localeCompare(b.code)),
  };
}

async function findStudent(key) {
  const value = String(key || '').trim();
  let query;
  if (OBJECT_ID.test(value) && mongoose.Types.ObjectId.isValid(value)) {
    query = User.findById(value);
  } else if (STUDENT_ID.test(value)) {
    query = User.findOne({ studentId: value });
  } else if (value.includes('@')) {
    query = User.findOne({ email: value.toLowerCase() });
  } else {
    return null;
  }
  return query
    .select('studentId fullName role advisor major faculty gpa currentSemester')
    .populate('advisor', 'fullName email')
    .lean();
}

exports.myAcademicHistory = async (req, res) => {
  try {
    const student = await findStudent(req.user._id);
    if (!student || !isStudentRole(student.role)) {
      return res.status(404).json({ message: 'Student not found' });
    }
    const history = await loadHistory(student);
    return res.json(history);
  } catch (err) {
    console.error('Could not load academic history:', err.message);
    return res.status(500).json({ message: 'Could not load academic history' });
  }
};

exports.studentAcademicHistory = async (req, res) => {
  try {
    const student = await findStudent(req.params.studentId);
    if (!student || !isStudentRole(student.role)) {
      return res.status(404).json({ message: 'Student not found' });
    }
    const history = await loadHistory(student);
    return res.json(history);
  } catch (err) {
    console.error('Could not load the student academic history:', err.message);
    return res.status(500).json({ message: 'Could not load the student academic history' });
  }
};

exports.mandatoryCourses = async (req, res) => {
  try {
    const student = await findStudent(req.params.studentId);
    if (!student || student.role !== ROLES.ADVISING_STUDENT) {
      return res.status(404).json({ message: 'Advising student not found' });
    }

    const [registrations, courses, approvedRequests, exitExamDecision] = await Promise.all([
      CourseRegistration.find({ student: student._id })
        .populate({ path: 'offering', populate: { path: 'course' } })
        .populate('term', 'academicYear name termStart termEnd')
        .lean(),
      student.faculty && student.major
        ? Course.find({ faculty: student.faculty, majors: student.major })
          .select('code name type creditHours')
          .lean()
        : Promise.resolve([]),
      MandatoryCourseRemovalRequest.find({ student: student._id, status: 'Approved' })
        .select('courseCode')
        .lean(),
      ExitExamDecision.findOne({ student: student._id }).select('courseCode decision').lean(),
    ]);
    const approvedExamCourse = exitExamDecision?.decision === 'Passed' ? exitExamDecision.courseCode : null;
    const candidates = mandatoryCourseCandidates(
      courses,
      registrations,
      new Date(),
      [...approvedRequests.map((item) => item.courseCode), approvedExamCourse].filter(Boolean)
    ).filter((course) => course.code !== approvedExamCourse);

    return res.json({
      student: {
        id: student._id,
        studentId: student.studentId,
        fullName: student.fullName,
      },
      courses: candidates,
    });
  } catch (err) {
    console.error('Could not load mandatory-course candidates:', err.message);
    return res.status(500).json({ message: 'Could not load mandatory-course candidates' });
  }
};

exports.ping = (req, res) => res.json({ module: 'history' });
exports.loadHistory = loadHistory;
