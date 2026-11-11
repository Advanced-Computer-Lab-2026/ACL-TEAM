const User = require('../models/User');
const Term = require('../models/Term');
const CourseRegistration = require('../models/CourseRegistration');
const SlotChangeRequest = require('../models/SlotChangeRequest');
const ROLES = require('../constants/roles');
const {
  notifyAdvisorSlotChangeSubmitted,
  notifyAdvisorSlotChangeWithdrawn,
  notifySlotChangeDecision,
} = require('../services/notificationService');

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

async function loadSchedule(student) {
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

// GET /api/schedules/slot-change-requests
exports.listSlotChangeRequests = async (req, res) => {
  try {
    const filter = {};
    if (req.user.role === ROLES.ADVISING_STUDENT) {
      filter.student = req.user._id;
    } else if (req.user.role === ROLES.ADVISOR) {
      filter.advisor = req.user._id;
      if (req.query?.studentId) filter.student = req.query.studentId;
    } else if ([ROLES.COORDINATOR, ROLES.ADMINISTRATOR].includes(req.user.role)) {
      if (req.query?.studentId) filter.student = req.query.studentId;
    } else {
      return res.status(403).json({ message: 'You are not allowed to view slot-change requests' });
    }

    const requests = await SlotChangeRequest.find(filter)
      .populate('student', 'fullName studentId email role advisor')
      .populate('advisor', 'fullName email')
      .sort({ submittedAt: -1 })
      .lean();

    return res.json({ requests });
  } catch (err) {
    console.error('Could not load slot-change requests:', err.message);
    return res.status(500).json({ message: 'Could not load slot-change requests' });
  }
};

// Helper: resolves a Mongoose User document or plain user object into a plain object with fullName, studentId, and advisor.
async function resolveStudentDoc(reqUser) {
  const plainUser = typeof reqUser?.toObject === 'function'
    ? reqUser.toObject()
    : (reqUser?._doc ? { ...reqUser._doc, ...reqUser } : { ...(reqUser || {}) });

  const inlineName = (
    plainUser.fullName ||
    plainUser.name ||
    [plainUser.firstName, plainUser.lastName].filter(Boolean).join(' ')
  )?.trim();

  if (inlineName && plainUser.advisor && plainUser.studentId) {
    return { ...plainUser, fullName: inlineName };
  }

  const fetched = await User.findById(reqUser._id)
    .select('fullName name firstName lastName studentId email role advisor')
    .lean();
  const dbObj = typeof fetched?.toObject === 'function'
    ? fetched.toObject()
    : (fetched?._doc ? { ...fetched._doc, ...fetched } : fetched);

  const fullName = (
    dbObj?.fullName ||
    dbObj?.name ||
    [dbObj?.firstName, dbObj?.lastName].filter(Boolean).join(' ') ||
    inlineName ||
    'A student'
  ).trim();

  return {
    ...plainUser,
    ...(dbObj || {}),
    fullName,
  };
}

// POST /api/schedules/slot-change-requests
// Advising Student submits a slot-change request -> notifies their assigned advisor.
exports.submitSlotChangeRequest = async (req, res) => {
  try {
    if (req.user.role !== ROLES.ADVISING_STUDENT) {
      return res.status(403).json({ message: 'Only advising students can submit slot-change requests' });
    }

    const courseCode = String(req.body?.courseCode || '').trim().toUpperCase();
    const slotType = String(req.body?.slotType || 'Tutorial').trim();
    const toGroupNumber = Number(req.body?.toGroupNumber);
    const fromGroupNumber = req.body?.fromGroupNumber != null ? Number(req.body.fromGroupNumber) : null;
    const reason = String(req.body?.reason || '').trim();

    if (!courseCode || !['Lecture', 'Tutorial', 'Lab'].includes(slotType) || !Number.isInteger(toGroupNumber) || toGroupNumber < 1) {
      return res.status(400).json({ message: 'Course code, valid slot type (Lecture, Tutorial, Lab), and destination group number are required' });
    }

    const studentDoc = await resolveStudentDoc(req.user);

    const advisorId = studentDoc?.advisor?._id || studentDoc?.advisor;
    if (!advisorId) {
      return res.status(409).json({ message: 'You do not have an assigned advisor to review a slot-change request' });
    }

    const created = await SlotChangeRequest.create({
      student: req.user._id,
      advisor: advisorId,
      courseCode,
      slotType,
      fromGroupNumber,
      toGroupNumber,
      reason,
      status: 'Pending',
    });

    if (typeof User.updateOne === 'function') {
      await User.updateOne(
        { _id: req.user._id },
        {
          $set: {
            workflowStatus: 'Change Request Pending',
            blockingStep: 'Advisor must respond to the change request',
            pendingRequestType: 'Slot change',
          },
        }
      );
    }

    await notifyAdvisorSlotChangeSubmitted(
      { ...studentDoc, _id: req.user._id, role: ROLES.ADVISING_STUDENT, advisor: advisorId },
      { student: req.user._id, advisor: advisorId, courseCode, slotType, toGroupNumber }
    );

    return res.status(201).json({
      message: 'Slot-change request submitted to your advisor.',
      request: created,
    });
  } catch (err) {
    console.error('Could not submit slot-change request:', err.message);
    return res.status(500).json({ message: 'Could not submit the slot-change request' });
  }
};

// DELETE /api/schedules/slot-change-requests/:requestId  (or PATCH .../withdraw)
// Advising Student withdraws an existing pending slot-change request -> notifies their assigned advisor.
exports.withdrawSlotChangeRequest = async (req, res) => {
  try {
    if (req.user.role !== ROLES.ADVISING_STUDENT) {
      return res.status(403).json({ message: 'Only advising students can withdraw their slot-change requests' });
    }

    const existing = await SlotChangeRequest.findById(req.params.requestId);
    if (!existing || String(existing.student) !== String(req.user._id)) {
      return res.status(404).json({ message: 'Slot-change request not found' });
    }
    if (existing.status !== 'Pending') {
      return res.status(409).json({ message: 'Only a pending slot-change request can be withdrawn' });
    }

    existing.status = 'Withdrawn';
    existing.withdrawnAt = new Date();
    if (typeof existing.save === 'function') {
      await existing.save();
    }

    const studentDoc = await resolveStudentDoc(req.user);

    const advisorId = studentDoc?.advisor?._id || studentDoc?.advisor || existing.advisor;

    await notifyAdvisorSlotChangeWithdrawn(
      { ...studentDoc, _id: req.user._id, role: ROLES.ADVISING_STUDENT, advisor: advisorId },
      {
        student: req.user._id,
        advisor: advisorId,
        courseCode: existing.courseCode,
        slotType: existing.slotType,
        toGroupNumber: existing.toGroupNumber,
      }
    );

    return res.json({
      message: 'Slot-change request withdrawn.',
      request: existing,
    });
  } catch (err) {
    console.error('Could not withdraw slot-change request:', err.message);
    return res.status(500).json({ message: 'Could not withdraw the slot-change request' });
  }
};

// PATCH /api/schedules/slot-change-requests/:requestId/decision
// Assigned Advisor or Coordinator approves or rejects a pending slot-change request -> notifies the Advising Student.
exports.decideSlotChangeRequest = async (req, res) => {
  try {
    const decision = String(req.body?.decision || req.body?.status || '').trim();
    const responseNote = String(req.body?.responseNote || req.body?.note || '').trim();
    if (!['Approved', 'Rejected'].includes(decision)) {
      return res.status(400).json({ message: 'Decision must be Approved or Rejected' });
    }

    const existing = await SlotChangeRequest.findById(req.params.requestId);
    if (!existing) {
      return res.status(404).json({ message: 'Slot-change request not found' });
    }
    if (req.user.role === ROLES.ADVISOR && String(existing.advisor) !== String(req.user._id)) {
      return res.status(403).json({ message: 'You can only decide slot-change requests for your assigned students' });
    }
    if (existing.status !== 'Pending') {
      return res.status(409).json({ message: 'This slot-change request has already been decided or withdrawn' });
    }

    existing.status = decision;
    existing.responseNote = responseNote;
    existing.reviewedBy = req.user._id;
    existing.reviewedAt = new Date();
    if (typeof existing.save === 'function') {
      await existing.save();
    }

    const student = await User.findById(existing.student).select('_id fullName studentId email role').lean();
    if (student && student.role === ROLES.ADVISING_STUDENT) {
      await notifySlotChangeDecision(student, {
        courseCode: existing.courseCode,
        slotType: existing.slotType,
        toGroupNumber: existing.toGroupNumber,
        decision,
        note: responseNote,
        recordStudentId: existing.student,
      });
    }

    return res.json({
      message: `Slot-change request ${decision.toLowerCase()}.`,
      request: existing,
    });
  } catch (err) {
    console.error('Could not decide slot-change request:', err.message);
    return res.status(500).json({ message: 'Could not decide the slot-change request' });
  }
};

exports.ping = (req, res) => res.json({ module: 'schedules' });
