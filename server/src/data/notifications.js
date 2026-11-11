const ROLES = require('../constants/roles');
const { NOTIFICATION_CATEGORIES } = require('../constants/notifications');

// Demo in-app notifications for every seeded account, written for that account's role
// and drawn from the seeded data (assigned advisors, workflow statuses, term deadlines).
// Real notifications are added on top of these by the actions testers perform.

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const formatDate = (date) => new Date(date).toLocaleDateString('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
});

// `ago` is how long before the seed run the notification was created.
const note = (user, message, type, ago, read = false, category = NOTIFICATION_CATEGORIES.GENERAL) => {
  const createdAt = new Date(Date.now() - ago);
  return { user: user._id, message, type, category, read, createdAt, updatedAt: createdAt };
};

const statusType = (status) => {
  if (['Processed', 'Swap Completed', 'Schedule Assigned', 'Ready to Process'].includes(status)) return 'success';
  if (['Swap Expired', 'Swap Withdrawn', 'Reopened'].includes(status)) return 'warning';
  return 'info';
};

const advisingStatusCategory = (status) => {
  if (status === 'Ready for Student Review') return NOTIFICATION_CATEGORIES.ADVISING_SCHEDULE_REVIEW;
  if (status === 'Change Request Pending') return NOTIFICATION_CATEGORIES.SLOT_CHANGE_DECISION;
  if (status === 'Processed' || status === 'Ready to Process') return NOTIFICATION_CATEGORIES.SCHEDULE_PROCESSING;
  if (status === 'Reopened') return NOTIFICATION_CATEGORIES.SCHEDULE_REOPENING;
  if (status === 'Pending Approval') return NOTIFICATION_CATEGORIES.EXTRA_HOURS_DECISION;
  if (status === 'Awaiting Payment Choice') return NOTIFICATION_CATEGORIES.PAYMENT;
  if (status === 'Deferred to Next Installment') return NOTIFICATION_CATEGORIES.DEFERRED_CHARGE;
  return NOTIFICATION_CATEGORIES.GENERAL;
};

function buildDemoNotifications({ admin, coordinator, advisors, students, term, courseCount, offeringCount }) {
  const advisingStudents = students.filter((s) => s.role === ROLES.ADVISING_STUDENT);
  const normalStudents = students.filter((s) => s.role === ROLES.NORMAL_STUDENT);
  const advisorById = new Map(advisors.map((a) => [String(a._id), a]));
  const label = (s) => `${s.fullName} (${s.studentId})`;
  const advisingDeadline = formatDate(term.advisingDeadline);
  const swapDeadline = formatDate(term.swapDeadline);
  const termName = `${term.name} ${term.academicYear}`;
  const notes = [];

  // Administrator
  notes.push(
    note(admin, `The ${termName} term was created. Advising deadline: ${advisingDeadline}.`, 'success', 6 * DAY, true),
    note(admin, `${courseCount} courses are in the course catalogue.`, 'info', 5 * DAY, true),
    note(admin, `${offeringCount} course offerings are published for ${termName}.`, 'success', 3 * DAY),
    note(admin, `The normal-student whole-schedule swap deadline is ${swapDeadline}.`, 'warning', 12 * HOUR),
  );

  // Coordinator
  const blocked = advisingStudents.filter((s) => s.blockingStep);
  notes.push(
    note(coordinator, `${advisors.length} advisors are in the advising system.`, 'info', 6 * DAY, true),
    note(coordinator, `${blocked.length} advising students have a blocking step awaiting action.`, 'warning', 2 * DAY),
  );
  for (const s of advisingStudents.filter((x) => ['Change Request Pending', 'Pending Approval'].includes(x.workflowStatus))) {
    notes.push(note(coordinator, `${label(s)} is now "${s.workflowStatus}".`, 'info', 20 * HOUR));
  }
  for (const s of normalStudents.filter((x) => x.workflowStatus === 'Swap Request Open')) {
    notes.push(note(coordinator, `${label(s)} opened a schedule swap request.`, 'info', 8 * HOUR));
  }

  // Advisors
  for (const advisor of advisors) {
    notes.push(note(advisor, `${coordinator.fullName} added you to the advising system.`, 'success', 7 * DAY, true));
    const mine = advisingStudents.filter((s) => String(s.advisor) === String(advisor._id));
    mine.forEach((s, i) => {
      notes.push(note(advisor, `${label(s)} was assigned to you as an advising student.`, 'info', (6 - i) * DAY, true, NOTIFICATION_CATEGORIES.STUDENT_ASSIGNED));
      if (s.workflowStatus === 'Change Request Pending') {
        notes.push(note(advisor, `${label(s)} submitted a slot-change request awaiting your review.`, 'warning', (10 - i * 3) * HOUR, false, NOTIFICATION_CATEGORIES.SLOT_CHANGE_SUBMITTED));
      } else if (s.blockingStep) {
        notes.push(note(advisor, `${label(s)} is "${s.workflowStatus}": ${s.blockingStep}.`, 'warning', (10 - i * 3) * HOUR));
      }
    });
    notes.push(note(advisor, `Reminder: the advising deadline is ${advisingDeadline}.`, 'warning', 4 * HOUR));
  }

  // Advising students
  for (const s of advisingStudents) {
    const advisor = advisorById.get(String(s.advisor));
    if (advisor) notes.push(note(s, `${advisor.fullName} (${advisor.email}) is now your advisor.`, 'info', 6 * DAY, true));
    notes.push(note(s, `Your schedule workflow status is now "${s.workflowStatus}".`, statusType(s.workflowStatus), DAY, false, advisingStatusCategory(s.workflowStatus)));
    if (s.blockingStep) notes.push(note(s, `Current step: ${s.blockingStep}.`, 'warning', 18 * HOUR, false, advisingStatusCategory(s.workflowStatus)));
    notes.push(note(s, `Submit your scheduling preferences before the advising deadline (${advisingDeadline}).`, 'warning', 3 * HOUR));
    if (s.walletBalance > 0) {
      notes.push(
        note(s, 'Refund of 3,000 EGP was credited to your wallet (Dropped course credit refund (CSEN 701)).', 'success', 3 * DAY, true, NOTIFICATION_CATEGORIES.REFUND),
        note(s, `Payment of 800 EGP was recorded (Extra credit-hour schedule fee payment). Remaining wallet balance: ${s.walletBalance} EGP.`, 'success', 2 * DAY, false, NOTIFICATION_CATEGORIES.PAYMENT),
        note(s, 'Charges of 1,200 EGP have been deferred to the next installment (Remaining advising charges deferred to next installment).', 'info', DAY, false, NOTIFICATION_CATEGORIES.DEFERRED_CHARGE),
      );
    }
  }

  // Normal students
  for (const s of normalStudents) {
    const swapCat = s.workflowStatus === 'Schedule Assigned'
      ? NOTIFICATION_CATEGORIES.SCHEDULE_PROCESSING
      : NOTIFICATION_CATEGORIES.SCHEDULE_SWAP;
    notes.push(
      note(s, `You were assigned to the standard schedule ${s.studyGroup} for ${termName}.`, 'success', 5 * DAY, true, NOTIFICATION_CATEGORIES.SCHEDULE_PROCESSING),
      note(s, `Your schedule status is now "${s.workflowStatus}".`, statusType(s.workflowStatus), DAY, false, swapCat),
      note(s, `Whole-schedule swaps close on ${swapDeadline}.`, 'warning', 6 * HOUR, false, NOTIFICATION_CATEGORIES.SCHEDULE_SWAP),
    );
  }

  return notes;
}

module.exports = { buildDemoNotifications };
