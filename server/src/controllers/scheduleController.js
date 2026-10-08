const User = require('../models/User');
const Term = require('../models/Term');
const CourseRegistration = require('../models/CourseRegistration');
const ROLES = require('../constants/roles');

const STUDENT_ROLES = [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT];
const STAFF_ROLES = [ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR];
const SLOT_KEYS = { Lecture: 'lecture', Tutorial: 'tutorial', Lab: 'lab' };
const OBJECT_ID = /^[a-f\d]{24}$/i;

async function findStudent(key) {
  const value = String(key || '').trim();
  let query;
  if (OBJECT_ID.test(value)) query = User.findById(value);
  else if (value.includes('@')) query = User.findOne({ email: value.toLowerCase() });
  else query = User.findOne({ studentId: value });
  return query.select('studentId fullName role advisor major faculty currentSemester enrollmentStatus scheduleStatus').lean();
}

function buildCourse(registration) {
  const offering = registration.offering;
  if (!offering?.course) return null;
  const assigned = new Set((registration.assignedSlots || []).map(String));
  const schedule = { lecture: [], tutorial: [], lab: [] };

  for (const slot of offering.slots || []) {
    const key = SLOT_KEYS[slot.type];
    if (!key || !assigned.has(String(slot._id))) continue;
    schedule[key].push({
      groupNumber: slot.groupNumber,
      day: slot.day,
      startTime: slot.startTime,
      endTime: slot.endTime,
      room: slot.room,
    });
  }
  for (const slots of Object.values(schedule)) {
    slots.sort((a, b) => a.day.localeCompare(b.day) || a.startTime.localeCompare(b.startTime));
  }

  return {
    registrationId: registration._id,
    offeringId: offering._id,
    code: offering.course.code,
    name: offering.course.name,
    schedule,
  };
}

function summarizeStudent(student) {
  return {
    id: student._id,
    studentId: student.studentId,
    fullName: student.fullName,
    major: student.major,
    faculty: student.faculty,
    currentSemester: student.currentSemester,
    status: student.scheduleStatus || student.enrollmentStatus || null,
    scheduleStatus: student.scheduleStatus || null,
  };
}

async function sendSchedule(student, res) {
  const now = new Date();
  // Date-only term ends are inclusive for their whole UTC calendar day, as with
  // the project's deadline fields. Precise timestamps retain their exact cutoff.
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const term = await Term.findOne({ termStart: { $lte: now }, $or: [{ termEnd: { $gte: now } }, { termEnd: today }] })
    .sort({ termStart: -1 })
    .lean();

  if (!term) {
    return res.json({
      student: summarizeStudent(student),
      term: null,
      courses: [],
    });
  }

  const registrations = await CourseRegistration.find({
    student: student._id,
    term: term._id,
    status: 'registered',
  })
    .populate({ path: 'offering', populate: { path: 'course', select: 'code name' } })
    .lean();

  const courses = registrations
    .filter((registration) => String(registration.offering?.term) === String(term._id))
    .map(buildCourse).filter(Boolean).sort((a, b) => a.code.localeCompare(b.code));
  return res.json({
    student: summarizeStudent(student),
    term: { id: term._id, name: term.name, academicYear: term.academicYear },
    courses,
  });
}

exports.mySchedule = async (req, res) => {
  try {
    return await sendSchedule(req.user, res);
  } catch (err) {
    console.error('Could not load the current schedule:', err.message);
    return res.status(500).json({ message: 'Could not load the current schedule' });
  }
};

exports.studentSchedule = async (req, res) => {
  const key = String(req.params.studentId).trim();
  if (!OBJECT_ID.test(key) && !key.includes('@') && !/^\d{2}-\d{5}$/.test(key)) {
    return res.status(400).json({ message: 'Invalid student ID' });
  }

  try {
    const student = await findStudent(key);
    if (!student || !STUDENT_ROLES.includes(student.role)) {
      return res.status(404).json({ message: 'Student not found' });
    }

    if (req.user.role === ROLES.ADVISOR && (
      student.role !== ROLES.ADVISING_STUDENT || String(student.advisor || '') !== String(req.user._id)
    )) {
      return res.status(404).json({ message: 'Student not found' });
    }
    if (!STAFF_ROLES.includes(req.user.role)) {
      return res.status(403).json({ message: 'You are not allowed to view this schedule' });
    }

    return await sendSchedule(student, res);
  } catch (err) {
    console.error('Could not load the student schedule:', err.message);
    return res.status(500).json({ message: 'Could not load the student schedule' });
  }
};

exports.ping = (req, res) => res.json({ module: 'schedules' });
