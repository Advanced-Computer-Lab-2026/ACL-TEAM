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

// Req 60 - the bachelor project has no weekly sessions, so it is listed with the schedule instead.
async function projectOf(draft) {
  if (!draft?.bachelorProject?.courseCode) return null;
  const requests = await require('../models/ExtraHoursRequest').find({ student: draft.student, term: draft.term }).lean();
  const project = require('../utils/bachelorProjectRules').bachelorProjectState(draft, requests);
  return { code: project.courseCode, name: 'Bachelor Project', semester: project.semester, creditHours: project.creditHours,
    approvalStatus: project.approvalStatus, paymentStatus: project.paymentStatus };
}

async function loadSchedule(student) {
  if (student.role === ROLES.ADVISING_STUDENT) {
    const draft = await require('../models/AdvisingScheduleDraft').findOne({ student: student._id }).lean();
    if (draft?.status === 'Processed' && draft.processedSchedule) {
      return { ...draft.processedSchedule, student: { ...summarizeStudent(student), status: 'Processed', scheduleStatus: 'Processed' },
        bachelorProject: await projectOf(draft),
        readOnly: true, message: 'Your final schedule has been processed. You can view, print and download it.' };
    }
    if (draft && draft.status !== 'Processed') {
      const summary = { ...summarizeStudent(student), status: draft.status, scheduleStatus: draft.status };
      if (draft.status !== 'Ready for Student Review') return { student: summary, term: null, courses: [], message: 'Your advising schedule is not ready for student review yet.' };
      const draftTerm = await Term.findById(draft.term).lean();
      const offerings = await require('../models/CourseOffering').find({ term: draft.term, course: { $in: draft.courses.map((c) => c.course) } }).populate('course', 'code name').lean();
      const courses = draft.courses.map((entry) => buildCourse({ assignedSlots: entry.assignedSlots,
        offering: offerings.find((o) => String(o.course?._id) === String(entry.course)) })).filter(Boolean);
      return { student: summary, term: draftTerm ? { id: draftTerm._id, name: draftTerm.name, academicYear: draftTerm.academicYear } : null,
        courses, bachelorProject: await projectOf(draft), readOnly: true, message: 'Ready for Student Review. Review your completed schedule; use Slot-change requests to request a change before the advising deadline.' };
    }
  }
  const now = new Date();
  // Date-only term ends are inclusive for their whole UTC calendar day, as with
  // the project's deadline fields. Precise timestamps retain their exact cutoff.
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const term = await Term.findOne({ termStart: { $lte: now }, $or: [{ termEnd: { $gte: now } }, { termEnd: today }] })
    .sort({ termStart: -1 })
    .lean();

  if (!term) {
    return {
      student: summarizeStudent(student),
      term: null,
      courses: [],
    };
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
  return {
    student: summarizeStudent(student),
    term: { id: term._id, name: term.name, academicYear: term.academicYear },
    courses,
  };
}

async function sendSchedule(student, res) {
  return res.json(await loadSchedule(student));
}

exports.mySchedulePdf = async (req, res) => {
  try {
    const schedule = await loadSchedule(req.user);
    const hasSessions = schedule.courses.some((course) => Object.values(course.schedule)
      .some((slots) => slots.some((slot) => slot.day !== 'Friday')));
    const status = String(schedule.student.scheduleStatus || '').trim().toLowerCase();
    if (!hasSessions || (status && status !== 'processed')) {
      return res.status(409).json({ message: 'A processed schedule with assigned sessions is required to download.' });
    }
    const createSchedulePdf = require('../utils/createSchedulePdf');
    const buffer = await createSchedulePdf(schedule);
    const filename = `schedule-${schedule.student.studentId || 'student'}-${schedule.term.name}-${schedule.term.academicYear}`
      .replace(/[^a-zA-Z0-9_-]/g, '-');
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}.pdf"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(buffer);
  } catch (err) {
    console.error('Could not create the schedule PDF:', err.message);
    return res.status(500).json({ message: 'Could not download the schedule PDF' });
  }
};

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

// Reqs 40–48 live in a focused controller shared by routes and callers.
const changes = require('./slotChangeController');
exports.listSlotChangeRequests = changes.list;
exports.submitSlotChangeRequest = changes.submit;
exports.withdrawSlotChangeRequest = changes.withdraw;
exports.decideSlotChangeRequest = changes.decide;
exports.ping = (req, res) => res.json({ module: 'schedules' });
