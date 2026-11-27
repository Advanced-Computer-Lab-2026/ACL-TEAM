const mongoose = require('mongoose');
const User = require('../models/User');
const ROLES = require('../constants/roles');
const { NOTIFICATION_CATEGORIES, isCategoryAllowedForRole } = require('../constants/notifications');
const notify = require('../utils/notify');

function unwrapDoc(entity) {
  if (!entity || typeof entity !== 'object') return entity;
  if (typeof entity.toObject === 'function') return entity.toObject();
  if (entity._doc && typeof entity._doc === 'object') return { ...entity._doc, ...entity };
  return entity;
}

function extractId(entity) {
  if (!entity) return null;
  const doc = unwrapDoc(entity);
  return doc?._id || doc?.id || entity._id || entity.id || entity;
}

function resolveStudentName(student) {
  const doc = unwrapDoc(student);
  if (!doc || typeof doc !== 'object') return 'A student';
  const combined = [doc.firstName, doc.lastName].filter(Boolean).join(' ').trim();
  const resolved = String(doc.fullName || doc.name || combined || '').trim();
  return resolved || 'A student';
}

function studentLabel(student) {
  const doc = unwrapDoc(student);
  const name = resolveStudentName(doc);
  const studentId = doc?.studentId ? String(doc.studentId).trim() : '';
  return studentId && name !== 'A student' ? `${name} (${studentId})` : name;
}

async function ensureStudentHydrated(student, fallbackStudentId = null) {
  const doc = unwrapDoc(student) || {};
  if (resolveStudentName(doc) !== 'A student') return doc;

  const id = extractId(doc) || extractId(fallbackStudentId);
  if (id && typeof User?.findById === 'function') {
    try {
      const queryOrDoc = User.findById(id);
      const fetched = queryOrDoc && typeof queryOrDoc.select === 'function'
        ? await queryOrDoc.select('fullName name firstName lastName studentId email role advisor')
        : await queryOrDoc;
      const plainFetched = unwrapDoc(fetched);
      if (plainFetched && typeof plainFetched === 'object') {
        return { ...plainFetched, ...doc, fullName: plainFetched.fullName || doc.fullName, studentId: plainFetched.studentId || doc.studentId };
      }
    } catch {
      // Fall back to in-memory student object if lookup fails
    }
  }
  return doc;
}

// Strict helper: sends a notification to a single student only if their role is allowed
// for the event category and the record belongs to that student.
async function sendToStudent(student, { message, type = 'info', category, recordStudentId }) {
  const studentId = extractId(student);
  if (!studentId || !student?.role || !message) return [];
  if (![ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT].includes(student.role)) return [];
  if (recordStudentId && String(extractId(recordStudentId)) !== String(studentId)) return [];
  if (!isCategoryAllowedForRole(category, student.role)) return [];

  return notify([
    {
      user: studentId,
      role: student.role,
      message,
      type,
      category,
    },
  ]);
}

// 1. Open or completed group-based schedule swaps (Normal Students ONLY)
async function notifyScheduleSwap(student, { status = 'open', groupName = '', partnerName = '', recordStudentId } = {}) {
  if (!student || student.role !== ROLES.NORMAL_STUDENT) return [];
  const normalized = String(status).trim().toLowerCase();
  let message;
  let type = 'info';

  if (normalized === 'completed') {
    message = `Your group-based schedule swap${groupName ? ` to ${groupName}` : ''}${partnerName ? ` with ${partnerName}` : ''} has been completed.`;
    type = 'success';
  } else if (normalized === 'withdrawn') {
    message = `Your group-based schedule swap request${groupName ? ` for ${groupName}` : ''} was withdrawn.`;
    type = 'warning';
  } else if (normalized === 'expired') {
    message = `Your group-based schedule swap request${groupName ? ` for ${groupName}` : ''} has expired.`;
    type = 'warning';
  } else {
    message = `Your group-based schedule swap request${groupName ? ` for ${groupName}` : ''} is now open.`;
    type = 'info';
  }

  return sendToStudent(student, {
    message,
    type,
    category: NOTIFICATION_CATEGORIES.SCHEDULE_SWAP,
    recordStudentId,
  });
}

// 2a. Advising schedule review (Advising Students ONLY)
async function notifyAdvisingScheduleReview(student, { status = 'Ready for Student Review', note = '', recordStudentId } = {}) {
  if (!student || student.role !== ROLES.ADVISING_STUDENT) return [];
  const cleanNote = String(note || '').trim();
  const message = status === 'Ready for Student Review'
    ? `Your advising draft schedule is ready for your review.${cleanNote ? ` Note: ${cleanNote}` : ''}`
    : `Your advising schedule review status was updated to "${status}".${cleanNote ? ` Note: ${cleanNote}` : ''}`;

  return sendToStudent(student, {
    message,
    type: status === 'Approved' ? 'success' : 'info',
    category: NOTIFICATION_CATEGORIES.ADVISING_SCHEDULE_REVIEW,
    recordStudentId,
  });
}

// 2b. Slot-change decisions (Advising Students ONLY)
async function notifySlotChangeDecision(student, { courseCode = '', slotType = '', toGroupNumber = '', decision = 'Approved', note = '', recordStudentId } = {}) {
  if (!student || student.role !== ROLES.ADVISING_STUDENT) return [];
  const normalized = String(decision).trim();
  const approved = normalized.toLowerCase() === 'approved';
  const target = [courseCode, slotType, toGroupNumber ? `Group ${toGroupNumber}` : ''].filter(Boolean).join(' · ');
  const cleanNote = String(note || '').trim();
  const message = `Your slot-change request${target ? ` for ${target}` : ''} was ${approved ? 'approved' : 'rejected'}.${cleanNote ? ` ${cleanNote}` : ''}`;

  return sendToStudent(student, {
    message,
    type: approved ? 'success' : 'warning',
    category: NOTIFICATION_CATEGORIES.SLOT_CHANGE_DECISION,
    recordStudentId,
  });
}

// 3. Schedule processing or reopening
async function notifyScheduleProcessingOrReopening(student, { action = 'processed', groupName = '', reason = '', recordStudentId } = {}) {
  if (!student || ![ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT].includes(student.role)) return [];
  const normalized = String(action).trim().toLowerCase();

  if (normalized === 'reopened' || normalized === 'reopen') {
    // Reopening an advising schedule applies only to Advising Students
    if (student.role !== ROLES.ADVISING_STUDENT) return [];
    const cleanReason = String(reason || '').trim();
    return sendToStudent(student, {
      message: `Your schedule has been reopened for revision.${cleanReason ? ` Reason: ${cleanReason}` : ''}`,
      type: 'warning',
      category: NOTIFICATION_CATEGORIES.SCHEDULE_REOPENING,
      recordStudentId,
    });
  }

  const message = groupName
    ? `Your schedule (${groupName}) has been processed.`
    : 'Your schedule has been processed and finalized.';

  return sendToStudent(student, {
    message,
    type: 'success',
    category: NOTIFICATION_CATEGORIES.SCHEDULE_PROCESSING,
    recordStudentId,
  });
}

// 4. Extra-hours request decisions (Advising Students ONLY)
async function notifyExtraHoursDecision(student, { requestedHours = null, decision = 'Approved', note = '', recordStudentId } = {}) {
  if (!student || student.role !== ROLES.ADVISING_STUDENT) return [];
  const approved = String(decision).trim().toLowerCase() === 'approved';
  const hoursText = requestedHours != null ? ` (${requestedHours} credit hours)` : '';
  const cleanNote = String(note || '').trim();
  const message = `Your extra-hours request${hoursText} was ${approved ? 'approved' : 'rejected'}.${cleanNote ? ` ${cleanNote}` : ''}`;

  return sendToStudent(student, {
    message,
    type: approved ? 'success' : 'warning',
    category: NOTIFICATION_CATEGORIES.EXTRA_HOURS_DECISION,
    recordStudentId,
  });
}

// Req 96 - the Advisor withdrew an extra-hours request before the Coordinator decided it.
async function notifyExtraHoursWithdrawn(student, { requestedHours = null, note = '', recordStudentId } = {}) {
  if (!student || student.role !== ROLES.ADVISING_STUDENT) return [];
  const hoursText = requestedHours != null ? ` (${requestedHours} credit hours)` : '';
  const cleanNote = String(note || '').trim();
  return sendToStudent(student, {
    message: `Your Advisor withdrew the extra-hours request${hoursText} before the Coordinator decided it.${cleanNote ? ` ${cleanNote}` : ''}`,
    type: 'info',
    category: NOTIFICATION_CATEGORIES.EXTRA_HOURS_DECISION,
    recordStudentId,
  });
}

// 5. Payments, deferred charges, and refunds (Advising Students ONLY)
async function notifyPaymentSettlement(student, { eventType = 'payment', amount = 0, reference = '', balanceAfter = null, recordStudentId } = {}) {
  if (!student || student.role !== ROLES.ADVISING_STUDENT) return [];
  const normalized = String(eventType).trim().toLowerCase();
  const formattedAmount = Number.isFinite(Number(amount)) && Number(amount) > 0 ? `${Number(amount).toLocaleString()} EGP` : '';
  const refText = reference ? ` (${reference})` : '';
  const balanceText = balanceAfter != null && Number.isFinite(Number(balanceAfter)) ? ` Wallet balance: ${Number(balanceAfter).toLocaleString()} EGP.` : '';

  if (normalized === 'deferred' || normalized === 'deferred_charge') {
    return sendToStudent(student, {
      message: `Your schedule charges${formattedAmount ? ` of ${formattedAmount}` : ''}${refText} have been deferred to the next installment.`,
      type: 'warning',
      category: NOTIFICATION_CATEGORIES.DEFERRED_CHARGE,
      recordStudentId,
    });
  }

  if (normalized === 'refund') {
    return sendToStudent(student, {
      message: `A refund${formattedAmount ? ` of ${formattedAmount}` : ''}${refText} was credited to your wallet.${balanceText}`,
      type: 'success',
      category: NOTIFICATION_CATEGORIES.REFUND,
      recordStudentId,
    });
  }

  if (normalized === 'top_up') {
    return sendToStudent(student, {
      message: `${formattedAmount || 'Funds'}${refText} ${formattedAmount ? 'was' : 'were'} added to your wallet through the payment gateway.${balanceText}`,
      type: 'success',
      category: NOTIFICATION_CATEGORIES.PAYMENT,
      recordStudentId,
    });
  }

  return sendToStudent(student, {
    message: `Your payment${formattedAmount ? ` of ${formattedAmount}` : ''}${refText} was recorded.${balanceText}`,
    type: 'success',
    category: NOTIFICATION_CATEGORIES.PAYMENT,
    recordStudentId,
  });
}

// 6. Graduation-plan decisions and exit-exam decisions (Advising Students ONLY)
async function notifyGraduationOrExitExamDecision(student, { decisionType = 'graduation_plan', decision = 'Approved', note = '', recordStudentId } = {}) {
  if (!student || student.role !== ROLES.ADVISING_STUDENT) return [];
  const normalizedType = String(decisionType).trim().toLowerCase();
  const isExitExam = normalizedType === 'exit_exam' || normalizedType === 'exit-exam' || normalizedType === 'exit_exam_decision';
  const positive = ['accepted', 'approved', 'passed', 'cleared'].includes(String(decision).trim().toLowerCase());
  const cleanNote = String(note || '').trim();

  const label = isExitExam ? 'exit-exam' : 'graduation-plan';
  const category = isExitExam
    ? NOTIFICATION_CATEGORIES.EXIT_EXAM_DECISION
    : NOTIFICATION_CATEGORIES.GRADUATION_PLAN_DECISION;

  return sendToStudent(student, {
    message: `Your ${label} decision has been recorded: ${decision}.${cleanNote ? ` ${cleanNote}` : ''}`,
    type: positive ? 'success' : 'warning',
    category,
    recordStudentId,
  });
}

// Req 3a. Advisor notification when an advising student is assigned to them
async function notifyAdvisorStudentAssigned(advisor, student, previousAdvisor = null) {
  if (!student || student.role !== ROLES.ADVISING_STUDENT) return [];
  const advisorId = extractId(advisor);
  const studentId = extractId(student);
  const previousId = extractId(previousAdvisor);
  if (!advisorId || !studentId) return [];

  const label = studentLabel(student);
  const entries = [
    {
      user: studentId,
      role: ROLES.ADVISING_STUDENT,
      message: previousAdvisor?.fullName
        ? `Your advisor was changed from ${previousAdvisor.fullName} to ${advisor.fullName} (${advisor.email}).`
        : `${advisor.fullName} (${advisor.email}) is now your advisor.`,
      type: 'info',
    },
    {
      user: advisorId,
      role: ROLES.ADVISOR,
      message: `${label} was assigned to you as an advising student.`,
      type: 'success',
      category: NOTIFICATION_CATEGORIES.STUDENT_ASSIGNED,
    },
  ];

  if (previousId && String(previousId) !== String(advisorId)) {
    entries.push({
      user: previousId,
      role: ROLES.ADVISOR,
      message: `${label} was reassigned from you to ${advisor.fullName}.`,
      type: 'warning',
      category: NOTIFICATION_CATEGORIES.STUDENT_ASSIGNED,
    });
  }

  return notify(entries);
}

// Req 3b. Advisor notification when an assigned advising student submits a slot-change request
async function notifyAdvisorSlotChangeSubmitted(student, requestDetails = {}) {
  const hydratedStudent = await ensureStudentHydrated(student, requestDetails.student);
  if (!hydratedStudent || hydratedStudent.role !== ROLES.ADVISING_STUDENT) return [];
  const assignedAdvisorId = extractId(hydratedStudent.advisor);
  const targetAdvisorId = extractId(requestDetails.advisor) || assignedAdvisorId;
  if (!assignedAdvisorId || String(targetAdvisorId) !== String(assignedAdvisorId)) return [];
  if (requestDetails.student && String(extractId(requestDetails.student)) !== String(extractId(hydratedStudent))) return [];

  const label = studentLabel(hydratedStudent);
  const target = [
    requestDetails.courseCode,
    requestDetails.slotType,
    requestDetails.toGroupNumber ? `Group ${requestDetails.toGroupNumber}` : '',
  ].filter(Boolean).join(' · ');

  return notify([
    {
      user: assignedAdvisorId,
      role: ROLES.ADVISOR,
      message: `${label} submitted a slot-change request${target ? ` for ${target}` : ''}.`,
      type: 'info',
      category: NOTIFICATION_CATEGORIES.SLOT_CHANGE_SUBMITTED,
    },
  ]);
}

// Req 3c. Advisor notification when an assigned advising student withdraws an existing slot-change request
async function notifyAdvisorSlotChangeWithdrawn(student, requestDetails = {}) {
  const hydratedStudent = await ensureStudentHydrated(student, requestDetails.student);
  if (!hydratedStudent || hydratedStudent.role !== ROLES.ADVISING_STUDENT) return [];
  const assignedAdvisorId = extractId(hydratedStudent.advisor);
  const targetAdvisorId = extractId(requestDetails.advisor) || assignedAdvisorId;
  if (!assignedAdvisorId || String(targetAdvisorId) !== String(assignedAdvisorId)) return [];
  if (requestDetails.student && String(extractId(requestDetails.student)) !== String(extractId(hydratedStudent))) return [];

  const label = studentLabel(hydratedStudent);
  const target = [
    requestDetails.courseCode,
    requestDetails.slotType,
    requestDetails.toGroupNumber ? `Group ${requestDetails.toGroupNumber}` : '',
  ].filter(Boolean).join(' · ');

  return notify([
    {
      user: assignedAdvisorId,
      role: ROLES.ADVISOR,
      message: `${label} withdrew their slot-change request${target ? ` for ${target}` : ''}.`,
      type: 'warning',
      category: NOTIFICATION_CATEGORIES.SLOT_CHANGE_WITHDRAWN,
    },
  ]);
}

// Coordinator notifications: something needs the Coordinator's action.
// Every active Coordinator is notified. The notification carries what it is about
// (kind, target entity id, student name and ID) so the UI can show and open it.
const COORDINATOR_ACTIONS = {
  graduation_plan: { category: NOTIFICATION_CATEGORIES.COORDINATOR_GRADUATION_PLAN, entityType: 'graduation_plan', text: 'submitted a graduation plan for your review' },
  exit_exam: { category: NOTIFICATION_CATEGORIES.COORDINATOR_EXIT_EXAM, entityType: 'exit_exam_request', text: 'has an exit-exam request that needs your decision' },
  course_removal: { category: NOTIFICATION_CATEGORIES.COORDINATOR_COURSE_REMOVAL, entityType: 'mandatory_course_removal_request', text: 'has a mandatory-course removal request that needs your decision' },
  extra_hours: { category: NOTIFICATION_CATEGORIES.COORDINATOR_EXTRA_HOURS, entityType: 'extra_hours_request', text: 'has an extra-hours request that needs your decision' },
  financial_reversal: { category: NOTIFICATION_CATEGORIES.COORDINATOR_FINANCIAL_REVERSAL, entityType: 'financial_reversal_request', text: 'has asked for a financial reversal that needs your decision' },
};

async function notifyCoordinators(kind, student, { entityId, detail = '' } = {}) {
  const action = COORDINATOR_ACTIONS[kind];
  if (!action || !student) return [];
  const canQuery = mongoose.connection.readyState === 1 || Boolean(User.find && User.find._isMockFunction);
  if (!canQuery) return [];
  try {
    const query = User.find({ role: ROLES.COORDINATOR, isActive: { $ne: false } });
    const coordinators = await (query && typeof query.select === 'function' ? query.select('_id').lean() : query);
    const doc = unwrapDoc(student);
    const name = resolveStudentName(doc);
    const studentId = doc?.studentId ? String(doc.studentId) : '';
    const who = studentId && name !== 'A student' ? `${name} (${studentId})` : name;
    const message = `${who} ${action.text}${detail ? ` — ${detail}` : ''}.`;
    return await notify((coordinators || []).map((coordinator) => ({
      user: coordinator._id,
      role: ROLES.COORDINATOR,
      message,
      type: 'warning',
      category: action.category,
      meta: {
        entityType: action.entityType,
        entityId: entityId ? String(extractId(entityId)) : undefined,
        studentName: name,
        studentId,
      },
    })));
  } catch (err) {
    console.error('Could not notify the Coordinators:', err.message);
    return [];
  }
}

module.exports = {
  notifyScheduleSwap,
  notifyAdvisingScheduleReview,
  notifySlotChangeDecision,
  notifyScheduleProcessingOrReopening,
  notifyExtraHoursDecision,
  notifyExtraHoursWithdrawn,
  notifyPaymentSettlement,
  notifyGraduationOrExitExamDecision,
  notifyAdvisorStudentAssigned,
  notifyAdvisorSlotChangeSubmitted,
  notifyAdvisorSlotChangeWithdrawn,
  notifyCoordinators,
};

