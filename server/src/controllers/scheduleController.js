const Schedule = require('../models/Schedule');
const User = require('../models/User');
const ROLES = require('../constants/roles');

const studentRoles = [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT];
const staffRoles = [ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR];

function visibleStatuses(role) {
  if (role === ROLES.NORMAL_STUDENT) return ['Processed'];
  if (role === ROLES.ADVISING_STUDENT) return ['Ready for Student Review', 'Processed'];
  return ['Draft', 'Ready for Student Review', 'Processed'];
}

async function findCurrentSchedule(student, viewerRole) {
  return Schedule.findOne({
    student: student._id,
    isCurrent: true,
    status: { $in: visibleStatuses(viewerRole) },
  }).sort({ updatedAt: -1 }).lean();
}

function sendSchedule(res, student, schedule) {
  if (!schedule) return res.status(404).json({ message: 'No schedule is available to view.' });
  return res.json({
    student: {
      fullName: student.fullName,
      studentId: student.studentId,
      major: student.major,
      faculty: student.faculty,
    },
    schedule: {
      term: schedule.term,
      status: schedule.status,
      updatedAt: schedule.updatedAt,
      courses: schedule.courses,
    },
  });
}

exports.getMySchedule = async (req, res, next) => {
  try {
    if (!studentRoles.includes(req.user.role)) {
      return res.status(403).json({ message: 'This view is for student accounts.' });
    }
    const schedule = await findCurrentSchedule(req.user, req.user.role);
    return sendSchedule(res, req.user, schedule);
  } catch (error) {
    next(error);
  }
};

exports.getStudentSchedule = async (req, res, next) => {
  try {
    if (!staffRoles.includes(req.user.role)) {
      return res.status(403).json({ message: 'You are not allowed to view another student’s schedule.' });
    }

    const student = await User.findOne({
      studentId: req.params.studentId,
      role: { $in: studentRoles },
      isActive: true,
    }).select('fullName studentId role advisor major faculty');

    if (!student) return res.status(404).json({ message: 'Student not found.' });
    if (req.user.role === ROLES.ADVISOR && (
      student.role !== ROLES.ADVISING_STUDENT || String(student.advisor || '') !== String(req.user._id)
    )) {
      return res.status(403).json({ message: 'This student is not assigned to you.' });
    }

    const schedule = await findCurrentSchedule(
      student,
      student.role === ROLES.ADVISING_STUDENT ? req.user.role : ROLES.NORMAL_STUDENT
    );
    return sendSchedule(res, student, schedule);
  } catch (error) {
    next(error);
  }
};
