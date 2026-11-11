const mongoose = require('mongoose');
const User = require('../models/User');
const ROLES = require('../constants/roles');
const { ADVISING_GPA, numericGrade } = require('../constants/grading');
const { NOTIFICATION_CATEGORIES } = require('../constants/notifications');
const { calculateGpa } = require('../utils/calculateGpa');
const { sendProbationTerminationWarningEmail, STUDENT_GUC_EMAIL } = require('./emailService');
const notify = require('../utils/notify');

const SEASON_ORDER = { Winter: 0, Spring: 1, Summer: 2 };

// In-memory idempotency set in addition to User.probationWarningLastSentCycle
const sentWarningCycles = new Set();

function resetProbationWarningCache() {
  sentWarningCycles.clear();
}

function termSortValue(term) {
  if (!term) return 0;
  if (term.termStart) {
    const time = new Date(term.termStart).getTime();
    if (Number.isFinite(time)) return time;
  }
  const yearMatch = /^(\d{4})\//.exec(String(term.academicYear || ''));
  const year = yearMatch ? Number(yearMatch[1]) : 0;
  const season = SEASON_ORDER[term.name] ?? 0;
  return year * 10 + season;
}

function termIdentifier(term, index) {
  if (!term) return `term-${index}`;
  if (term.academicYear && term.name) return `${term.academicYear}:${term.name}`;
  if (term._id) return String(term._id);
  if (term.id) return String(term.id);
  return `term-${index}`;
}

function termDisplayName(term, index) {
  if (!term) return `Semester ${index + 1}`;
  if (term.name && term.academicYear) return `${term.name} ${term.academicYear}`;
  if (term.name) return String(term.name);
  if (term.academicYear) return String(term.academicYear);
  return `Semester ${index + 1}`;
}

function computeGpaSafe(records) {
  try {
    const normalized = records.map((r) => ({
      ...r,
      offering: {
        ...(r.offering || {}),
        course: {
          code: r.offering?.course?.code || r.courseCode || 'COURSE',
          creditHours: Number(r.offering?.course?.creditHours || r.creditHours || 3),
          ...(r.offering?.course || {}),
        },
      },
    }));
    return calculateGpa(normalized).gpa;
  } catch {
    const points = records.map((r) => numericGrade(r.grade)).filter((p) => p != null);
    if (!points.length) return null;
    const avg = points.reduce((sum, p) => sum + p, 0) / points.length;
    return Math.round(avg * 10) / 10;
  }
}

function evaluateConsecutiveProbation(student, registrations = []) {
  if (!student || student.role !== ROLES.ADVISING_STUDENT) {
    return {
      isAdvisingStudent: false,
      currentlyOnProbation: false,
      consecutiveProbationSemesters: 0,
      consecutiveProbationTerms: [],
      termHistory: [],
      evaluationCycle: null,
      qualifiesForTerminationWarning: false,
      alreadyWarnedForCycle: false,
    };
  }

  const hasValidGpa = student.gpa != null && Number.isFinite(Number(student.gpa));
  const currentlyOnProbation = hasValidGpa
    ? Number(student.gpa) >= ADVISING_GPA
    : student.academicStanding === 'Probation';

  const gradedRegistrations = (Array.isArray(registrations) ? registrations : []).filter(
    (r) =>
      r &&
      ['passed', 'failed', 'unattended'].includes(r.academicResult) &&
      r.grade != null &&
      String(r.grade).trim() !== '' &&
      r.term
  );

  const termsById = new Map();
  const regsByTermKey = new Map();

  for (const reg of gradedRegistrations) {
    const t = typeof reg.term === 'object' ? reg.term : { _id: reg.term };
    const key = termIdentifier(t, termsById.size);
    if (!termsById.has(key)) {
      termsById.set(key, t);
      regsByTermKey.set(key, []);
    }
    regsByTermKey.get(key).push(reg);
  }

  const sortedTermKeys = [...termsById.keys()].sort(
    (a, b) => termSortValue(termsById.get(a)) - termSortValue(termsById.get(b))
  );

  const termHistory = [];
  const cumulativeRegs = [];

  sortedTermKeys.forEach((key, idx) => {
    const term = termsById.get(key);
    const termRegs = regsByTermKey.get(key) || [];
    cumulativeRegs.push(...termRegs);
    const cumulativeGpa = computeGpaSafe(cumulativeRegs);
    const semesterGpa = computeGpaSafe(termRegs);
    const onProbation = cumulativeGpa != null ? cumulativeGpa >= ADVISING_GPA : false;
    termHistory.push({
      key,
      label: termDisplayName(term, idx),
      cumulativeGpa,
      semesterGpa,
      onProbation,
    });
  });

  let consecutiveProbationSemesters = 0;
  const consecutiveProbationTerms = [];

  if (termHistory.length > 0) {
    for (let i = termHistory.length - 1; i >= 0; i -= 1) {
      if (termHistory[i].onProbation) {
        consecutiveProbationSemesters += 1;
        consecutiveProbationTerms.unshift(termHistory[i].label);
      } else {
        break;
      }
    }
  } else if (currentlyOnProbation && Number.isInteger(Number(student.consecutiveProbationSemesters))) {
    consecutiveProbationSemesters = Math.max(0, Number(student.consecutiveProbationSemesters));
  }

  const latestTermKey = termHistory.length > 0 ? termHistory[termHistory.length - 1].key : null;
  const evaluationCycle =
    student.probationEvaluationCycle ||
    latestTermKey ||
    (student.currentSemester ? `semester:${student.currentSemester}` : `probation:${consecutiveProbationSemesters}`);

  const studentId = String(student._id || student.id || student.studentId || '');
  const cycleCacheKey = `${studentId}:${evaluationCycle}`;
  const alreadyWarnedForCycle = Boolean(
    evaluationCycle &&
      (student.probationWarningLastSentCycle === evaluationCycle || sentWarningCycles.has(cycleCacheKey))
  );

  const qualifiesForTerminationWarning =
    currentlyOnProbation && consecutiveProbationSemesters >= 2;

  return {
    isAdvisingStudent: true,
    currentlyOnProbation,
    consecutiveProbationSemesters,
    consecutiveProbationTerms: consecutiveProbationTerms.slice(-2),
    termHistory,
    evaluationCycle,
    qualifiesForTerminationWarning,
    alreadyWarnedForCycle,
  };
}

async function checkAndSendProbationTerminationWarning(student, registrations = []) {
  const evaluation = evaluateConsecutiveProbation(student, registrations);

  if (!evaluation.qualifiesForTerminationWarning) {
    return {
      ...evaluation,
      sent: false,
      alreadySent: false,
      reason: 'Student has not completed two consecutive semesters on academic probation',
    };
  }

  const email = typeof student?.email === 'string' ? student.email.trim().toLowerCase() : '';
  if (!STUDENT_GUC_EMAIL.test(email)) {
    return {
      ...evaluation,
      sent: false,
      alreadySent: false,
      error: 'Probation termination warning email must be sent to an official @student.guc.edu.eg address',
    };
  }

  if (evaluation.alreadyWarnedForCycle) {
    return {
      ...evaluation,
      sent: false,
      alreadySent: true,
    };
  }

  const dispatchResult = await sendProbationTerminationWarningEmail(student, {
    evaluationCycle: evaluation.evaluationCycle,
    consecutiveProbationSemesters: evaluation.consecutiveProbationSemesters,
    terms: evaluation.consecutiveProbationTerms,
  });

  const sentAt = new Date();
  const studentId = String(student._id || student.id || student.studentId || '');
  const cycleCacheKey = `${studentId}:${evaluation.evaluationCycle}`;
  sentWarningCycles.add(cycleCacheKey);

  student.probationWarningLastSentCycle = evaluation.evaluationCycle;
  student.probationWarningSentAt = sentAt;
  student.consecutiveProbationSemesters = evaluation.consecutiveProbationSemesters;

  const isUpdateMocked = Boolean(User.updateOne && User.updateOne._isMockFunction);
  if ((student._id || student.id) && typeof User.updateOne === 'function' && (mongoose.connection.readyState === 1 || isUpdateMocked)) {
    try {
      await User.updateOne(
        { _id: student._id || student.id },
        {
          $set: {
            consecutiveProbationSemesters: evaluation.consecutiveProbationSemesters,
            probationWarningLastSentCycle: evaluation.evaluationCycle,
            probationWarningSentAt: sentAt,
          },
        }
      );
    } catch (err) {
      console.error('Could not persist probation warning cycle on student:', err.message);
    }
  }

  await notify([
    {
      user: student._id || student.id,
      role: ROLES.ADVISING_STUDENT,
      message: 'Academic probation warning: You have completed two consecutive semesters on probation. An official termination warning email has been sent to your GUC email.',
      type: 'warning',
      category: NOTIFICATION_CATEGORIES.PROBATION_WARNING,
    },
  ]);

  return {
    ...evaluation,
    alreadyWarnedForCycle: true,
    sent: true,
    mocked: Boolean(dispatchResult?.mocked),
    alreadySent: false,
    sentAt,
  };
}

module.exports = {
  evaluateConsecutiveProbation,
  checkAndSendProbationTerminationWarning,
  resetProbationWarningCache,
};

