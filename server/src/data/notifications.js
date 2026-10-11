const ROLES = require('../constants/roles');

// Demo in-app notifications for every seeded account, written for that account's role
// and drawn from the seeded data (assigned advisors, workflow statuses, term deadlines).
// Real notifications are added on top of these by the actions testers perform.

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const formatDate = (date) => new Date(date).toLocaleDateString('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
});

// `ago` is how long before the seed run the notification was created.
const note = (user, message, type, ago, read = false) => {
  const createdAt = new Date(Date.now() - ago);
  return { user: user._id, message, type, read, createdAt, updatedAt: createdAt };
};

const statusType = (status) => {
  if (['Processed', 'Swap Completed', 'Schedule Assigned', 'Ready to Process'].includes(status)) return 'success';
  if (['Swap Expired', 'Swap Withdrawn', 'Reopened'].includes(status)) return 'warning';
  return 'info';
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
      notes.push(note(advisor, `${label(s)} was assigned to you as an advising student.`, 'info', (6 - i) * DAY, true));
      if (s.blockingStep) {
        notes.push(note(advisor, `${label(s)} is "${s.workflowStatus}": ${s.blockingStep}.`, 'warning', (10 - i * 3) * HOUR));
      }
    });
    notes.push(note(advisor, `Reminder: the advising deadline is ${advisingDeadline}.`, 'warning', 4 * HOUR));
  }

  // Advising students
  for (const s of advisingStudents) {
    const advisor = advisorById.get(String(s.advisor));
    if (advisor) notes.push(note(s, `${advisor.fullName} (${advisor.email}) is now your advisor.`, 'info', 6 * DAY, true));
    notes.push(note(s, `Your schedule workflow status is now "${s.workflowStatus}".`, statusType(s.workflowStatus), DAY));
    if (s.blockingStep) notes.push(note(s, `Current step: ${s.blockingStep}.`, 'warning', 18 * HOUR));
    notes.push(note(s, `Submit your scheduling preferences before the advising deadline (${advisingDeadline}).`, 'warning', 3 * HOUR));
    if (s.walletBalance > 0) notes.push(note(s, `Your wallet balance is ${s.walletBalance} EGP.`, 'info', 2 * DAY, true));
  }

  // Normal students
  for (const s of normalStudents) {
    notes.push(
      note(s, `You were assigned to the standard schedule ${s.studyGroup} for ${termName}.`, 'success', 5 * DAY, true),
      note(s, `Your schedule status is now "${s.workflowStatus}".`, statusType(s.workflowStatus), DAY),
      note(s, `Whole-schedule swaps close on ${swapDeadline}.`, 'warning', 6 * HOUR),
    );
  }

  return notes;
}

module.exports = { buildDemoNotifications };
