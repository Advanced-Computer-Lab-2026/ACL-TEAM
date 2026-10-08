const User = require('../models/User');
const ROLES = require('../constants/roles');

// Req 9 - Coordinator / Administrator open one student's details from the search or filter results.
// The student can be found by database id (what the list rows carry), student ID or GUC email.

const OBJECT_ID = /^[a-f0-9]{24}$/i;
const STUDENT_ROLES = [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT];

const FIELDS =
  'studentId fullName email role faculty major gpa studyGroup currentSemester academicStanding ' +
  'enrollmentStatus advisor workflowStatus blockingStep scheduleStatus standardScheduleGroup isActive updatedAt';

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
      workflowStatus: s.workflowStatus,
      blockingStep: s.blockingStep,
      scheduleStatus: s.scheduleStatus,
      accountStatus: s.isActive ? 'active' : 'inactive',
      advisor: s.advisor ? { id: s.advisor._id, fullName: s.advisor.fullName, email: s.advisor.email } : null,
      updatedAt: s.updatedAt,
    });
  } catch (err) {
    console.error('Could not load the student details:', err.message);
    res.status(500).json({ message: 'Could not load the student' });
  }
};
