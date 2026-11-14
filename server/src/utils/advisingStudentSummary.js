const { ADVISING_REASONS } = require('../constants/advising');

function semesterOf(course, major) {
  return Number(course.recommendedSemesterByMajor?.[major] ?? course.recommendedSemester);
}

function calculateCreditHourAllowances(student) {
  const semester = Number(student.currentSemester || 0);
  let standardAllowance = null;
  if (semester >= 3 && semester <= 4) standardAllowance = 34;
  else if (semester >= 5 && semester <= 6) standardAllowance = 30;
  else if (semester === 7) standardAllowance = 28;
  else if (semester >= 8) standardAllowance = 24;

  let allowance = standardAllowance;
  const isProbation = student.gpa != null && Number.isFinite(Number(student.gpa))
    ? Number(student.gpa) >= 3.7
    : student.academicStanding === 'Probation';
  if (allowance !== null && isProbation) {
    allowance = Math.min(standardAllowance, Math.ceil(standardAllowance * 0.75));
  }
  return { standardAllowance, allowance };
}

function deriveAdvisingReason(student, registrations) {
  if (student.role === 'Normal Student') return null;
  if (ADVISING_REASONS.includes(student.advisingReason)) return student.advisingReason;
  const isProbation = student.gpa != null && Number.isFinite(Number(student.gpa))
    ? Number(student.gpa) >= 3.7
    : student.academicStanding === 'Probation';
  if (isProbation) return 'Probation';

  const failuresByTerm = new Map();
  let hasUnattended = false;
  for (const registration of registrations) {
    if (registration.academicResult === 'unattended') hasUnattended = true;
    if (registration.academicResult !== 'failed') continue;
    const term = String(registration.term?._id || registration.term?.termStart || '');
    const code = registration.offering?.course?.code;
    if (!term || !code) continue;
    if (!failuresByTerm.has(term)) failuresByTerm.set(term, new Set());
    failuresByTerm.get(term).add(code);
  }
  if ([...failuresByTerm.values()].some((codes) => codes.size > 2)) {
    return 'More than two failed courses in a season';
  }
  if (hasUnattended) return 'Unattended courses';
  if (student.transferOrigin) return 'Transfer from another major/university';
  if (!['CS', 'DMET'].includes(student.major)) return 'Undeclared CS or DMET major';
  return null;
}

function isBachelorProjectEligible(student, courses, registrations) {
  if (student.role === 'Normal Student') return false;
  if (Number(student.currentSemester || 0) < 7 || !['CS', 'DMET'].includes(student.major)) return false;

  const passedCodes = new Set(
    registrations
      .filter((registration) => registration.academicResult === 'passed')
      .map((registration) => registration.offering?.course?.code)
      .filter(Boolean)
  );
  const courseByCode = new Map(courses.map((course) => [course.code, course]));
  const requiredCourses = courses.filter((course) => course.type !== 'elective'
    && semesterOf(course, student.major) >= 1
    && semesterOf(course, student.major) <= 6);
  const englishCourses = requiredCourses.filter((course) =>
    /\benglish\b|\bresearch paper writing\b|\brpw\b/i.test(`${course.code} ${course.name}`)
  );

  if (!englishCourses.length || englishCourses.some((course) => !passedCodes.has(course.code))) return false;

  const registrationByCode = new Map();
  for (const registration of registrations) {
    const code = registration.offering?.course?.code;
    if (!code) continue;
    if (!registrationByCode.has(code)) registrationByCode.set(code, []);
    registrationByCode.get(code).push(registration);
  }

  const exceptions = [];
  for (const course of requiredCourses) {
    if (passedCodes.has(course.code)) continue;
    const attempts = registrationByCode.get(course.code) || [];
    if (attempts.some((attempt) => attempt.academicResult === 'failed')) {
      exceptions.push(course.code);
    } else {
      return false;
    }
  }
  return exceptions.length <= 2 && exceptions.every((code) => courseByCode.has(code));
}

// The advising draft is the source of truth for an advising student's workflow; the stored user
// fields are used only when there is no draft. The student list and details page both use this.
function deriveWorkflow(student, draft) {
  const isAdvisingStudent = student.role === 'Advising Student';
  const workflowStatus = draft
    ? draft.status === 'Processed'
      ? 'Processed'
      : draft.settlementDecision === 'Deferred'
        ? 'Deferred to Next Installment'
        : draft.bachelorProject?.approvalStatus === 'Pending'
          ? 'Pending Approval'
          : draft.bachelorProject?.paymentStatus === 'Awaiting Payment Choice'
            ? 'Awaiting Payment Choice'
            : draft.status
    : isAdvisingStudent ? 'Not Started' : student.workflowStatus || 'Not Started';
  return { workflowStatus, blockingStep: draft?.blockingStep || (isAdvisingStudent ? null : student.blockingStep || null) };
}

function buildAdvisingStudentSummary(student, courses, registrations) {
  const { standardAllowance, allowance } = calculateCreditHourAllowances(student);
  const draft = student.advisingScheduleDraft;
  const isAdvisingStudent = student.role === 'Advising Student';
  const { workflowStatus, blockingStep } = deriveWorkflow(student, draft);
  return {
    advisingReason: deriveAdvisingReason(student, registrations),
    scheduleStatus: draft ? (draft.status === 'Processed' ? 'Processed' : 'Open draft')
      : isAdvisingStudent ? 'Not started'
        : student.scheduleStatus || (student.workflowStatus && student.workflowStatus !== 'Not Started' ? student.workflowStatus : 'Not started'),
    workflowStatus,
    blockingStep,
    standardCreditHourAllowance: standardAllowance,
    creditHourAllowance: allowance,
    bachelorProjectEligible: isBachelorProjectEligible(student, courses, registrations),
  };
}

module.exports = {
  calculateCreditHourAllowances,
  calculateCreditHourAllowance: (student) => calculateCreditHourAllowances(student).allowance,
  deriveAdvisingReason,
  isBachelorProjectEligible,
  buildAdvisingStudentSummary,
  deriveWorkflow,
};
