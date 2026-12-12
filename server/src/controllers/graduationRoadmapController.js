const mongoose = require('mongoose');
const User = require('../models/User');
const Course = require('../models/Course');
const Term = require('../models/Term');
const ROLES = require('../constants/roles');
const { isStudentRole } = require('../constants/grading');
const { MAX_TOTAL_HOURS } = require('../constants/extraHours');
const { calculateCreditHourAllowances } = require('../utils/advisingStudentSummary');
const { futureTerms } = require('../services/graduationPlanService');
const { loadHistory } = require('./historyController');
const { buildRoadmap } = require('../utils/graduationRoadmap');

// Graduation roadmap with delay impact.
// GET /api/graduation-roadmap/me                   - Normal Student, Advising Student
// GET /api/graduation-roadmap/student/:studentId   - Advisor (own students), Coordinator
// Read-only: it never creates or changes a graduation plan.

const STUDENT_FIELDS = 'studentId fullName role advisor major faculty gpa currentSemester academicStanding';
const STUDENT_ID = /^\d{2}-\d{5}$/;

async function roadmapFor(student, now = new Date()) {
  const [history, catalogCourses, calendarTerms] = await Promise.all([
    loadHistory(student),
    student.faculty && student.major
      ? Course.find({ faculty: student.faculty, majors: student.major })
        .select('code name type creditHours prerequisites offeringSeason recommendedSemester recommendedSemesterByMajor')
        .lean()
      : [],
    Term.find().select('name academicYear termStart termEnd').lean(),
  ]);
  const { standardAllowance } = calculateCreditHourAllowances(student);
  const roadmap = buildRoadmap({
    student,
    catalogCourses,
    history,
    terms: futureTerms(calendarTerms, now),
    baseCreditHourLimit: standardAllowance ?? MAX_TOTAL_HOURS,
  });
  return {
    generatedAt: now,
    student: {
      id: student._id, studentId: student.studentId, fullName: student.fullName, major: student.major || null,
      currentSemester: student.currentSemester ?? null,
    },
    ...roadmap,
  };
}

const fail = (res, err) => {
  console.error('Graduation roadmap failed:', err.message);
  return res.status(500).json({ message: 'Could not load the graduation roadmap' });
};

exports.mine = async (req, res) => {
  try {
    const student = await User.findById(req.user._id).select(STUDENT_FIELDS).lean();
    if (!student || !isStudentRole(student.role)) return res.status(404).json({ message: 'Student not found' });
    return res.json(await roadmapFor(student));
  } catch (err) {
    return fail(res, err);
  }
};

exports.forStudent = async (req, res) => {
  try {
    const key = String(req.params.studentId || '').trim();
    let query = null;
    if (mongoose.isValidObjectId(key)) query = User.findById(key);
    else if (STUDENT_ID.test(key)) query = User.findOne({ studentId: key });
    const student = query ? await query.select(STUDENT_FIELDS).lean() : null;
    if (!student || !isStudentRole(student.role)) return res.status(404).json({ message: 'Student not found' });
    // An Advisor sees the roadmap of their own assigned students only.
    if (req.user.role === ROLES.ADVISOR && String(student.advisor) !== String(req.user._id)) {
      return res.status(404).json({ message: 'Student not found' });
    }
    return res.json(await roadmapFor(student));
  } catch (err) {
    return fail(res, err);
  }
};
