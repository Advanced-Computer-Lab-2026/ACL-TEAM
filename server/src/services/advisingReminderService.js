const { DateTime } = require('luxon');
const { UNIVERSITY_TIME_ZONE } = require('../config/googleCalendar');
const Term = require('../models/Term');
const User = require('../models/User');
const Draft = require('../models/AdvisingScheduleDraft');
const Notification = require('../models/Notification');
const formatDatabaseError = require('../utils/formatDatabaseError');
const ROLES = require('../constants/roles');
const { NOTIFICATION_CATEGORIES } = require('../constants/notifications');

const DAY_MS = 86400000;
const REMINDER_DAYS = 7;

// Match the advising preference window: a date-only deadline includes its whole UTC day.
function effectiveDeadline(value) {
  const date = new Date(value);
  const midnight = date.getUTCHours() + date.getUTCMinutes() + date.getUTCSeconds() + date.getUTCMilliseconds() === 0;
  return new Date(date.getTime() + (midnight ? DAY_MS - 1 : 0));
}

async function reminderSnapshot(now = new Date()) {
  // Drafts are currently per student, not per term. Use the next advising window,
  // just as scheduling preferences do; never attach an expired deadline to a draft.
  const terms = await Term.find({ advisingDeadline: { $gte: new Date(now.getTime() - DAY_MS) } })
    .sort({ advisingDeadline: 1 }).lean();
  const term = terms.find((item) => effectiveDeadline(item.advisingDeadline) > now);
  if (!term) return { term: null, daysRemaining: null, schedules: [], recipients: [] };

  const recipients = await User.find({ isActive: true, role: { $in: [ROLES.ADVISOR, ROLES.COORDINATOR] } })
    .select('_id fullName role').lean();
  const advisors = new Map(recipients.filter((user) => user.role === ROLES.ADVISOR)
    .map((user) => [String(user._id), user]));
  const students = await User.find({ role: ROLES.ADVISING_STUDENT, isActive: true,
    enrollmentStatus: { $ne: 'inactive' }, advisor: { $in: [...advisors.values()].map((user) => user._id) } })
    .select('_id fullName studentId advisor').sort({ fullName: 1, _id: 1 }).lean();
  const drafts = await Draft.find({ student: { $in: students.map((student) => student._id) } })
    .select('student status blockingStep').lean();
  const byStudent = new Map(drafts.map((draft) => [String(draft.student), draft]));
  const schedules = students.flatMap((student) => {
    const draft = byStudent.get(String(student._id));
    if (draft?.status === 'Processed') return [];
    // Current assignment is authoritative, including after a reassignment.
    return [{ _id: student._id, fullName: student.fullName, studentId: student.studentId,
      advisor: advisors.get(String(student.advisor)), status: draft?.status || 'Not Started',
      blockingStep: draft?.blockingStep || 'Start the advising schedule' }];
  });
  const deadline = effectiveDeadline(term.advisingDeadline);
  return { term: { _id: term._id, name: term.name, academicYear: term.academicYear,
    advisingDeadline: deadline }, daysRemaining: Math.ceil((deadline - now) / DAY_MS), schedules, recipients };
}

function scopeSnapshot(snapshot, user) {
  const schedules = user.role === ROLES.ADVISOR
    ? snapshot.schedules.filter((schedule) => String(schedule.advisor._id) === String(user._id))
    : snapshot.schedules;
  return { term: snapshot.term, daysRemaining: snapshot.daysRemaining, reminderDays: REMINDER_DAYS,
    openCount: schedules.length, schedules };
}

function reminderKeyFor(term, user, now) {
  return `advising:${term._id}:${term.advisingDeadline.toISOString()}:${user._id}:${now.toISOString().slice(0, 10)}`;
}

// Only show today's unread reminder while the assignments and deadline still apply.
// Notification history is retained even after a schedule is processed or reassigned.
async function pendingAdvisingReminder(user, now = new Date()) {
  const snapshot = scopeSnapshot(await reminderSnapshot(now), user);
  if (!snapshot.term || snapshot.daysRemaining > REMINDER_DAYS || !snapshot.openCount) return null;
  const notification = await Notification.findOne({ user: user._id, read: false,
    category: NOTIFICATION_CATEGORIES.ADVISING_DEADLINE,
    reminderKey: reminderKeyFor(snapshot.term, user, now) }).lean();
  return notification ? { ...snapshot, notification } : null;
}

async function sendAdvisingReminders(now = new Date()) {
  const snapshot = await reminderSnapshot(now);
  if (!snapshot.term || snapshot.daysRemaining > REMINDER_DAYS) return 0;
  await Notification.init(); // Unique sparse key also protects concurrent server instances.
  let sent = 0;
  for (const user of snapshot.recipients) {
    const { openCount } = scopeSnapshot(snapshot, user);
    if (!openCount) continue;
    const deadline = snapshot.term.advisingDeadline.toISOString();
    const reminderKey = reminderKeyFor(snapshot.term, user, now);
    try {
      const result = await Notification.updateOne({ reminderKey }, { $setOnInsert: {
        user: user._id, reminderKey, category: NOTIFICATION_CATEGORIES.ADVISING_DEADLINE,
        type: 'warning', read: false, createdAt: now, updatedAt: now,
        message: `Advising deadline reminder: ${openCount} assigned schedule${openCount === 1 ? ' remains' : 's remain'} open for ${snapshot.term.name} ${snapshot.term.academicYear}. Deadline: ${DateTime.fromJSDate(snapshot.term.advisingDeadline, { zone: UNIVERSITY_TIME_ZONE }).toFormat('d LLL yyyy, HH:mm')} (Cairo time). Follow up with the assigned students before the deadline.`,
      } }, { upsert: true, runValidators: true, timestamps: false });
      sent += result.upsertedCount || 0;
    } catch (error) {
      if (error.code !== 11000) throw error; // Another worker already delivered today's reminder.
    }
  }
  return sent;
}

// Runs without browser activity. One immediate catch-up, then hourly checks;
// daily delivery is deduplicated in MongoDB, so restarting cannot send a duplicate.
function startAdvisingReminderScheduler({ intervalMs = 3600000 } = {}) {
  let inFlight = null;
  const tick = () => {
    if (inFlight) return inFlight;
    inFlight = sendAdvisingReminders()
      .catch((error) => console.error('Advising reminders failed:', formatDatabaseError(error)))
      .finally(() => { inFlight = null; });
    return inFlight;
  };
  void tick();
  const timer = setInterval(tick, intervalMs);
  timer.unref();
  return async () => { clearInterval(timer); await inFlight; };
}

module.exports = { effectiveDeadline, reminderSnapshot, scopeSnapshot, pendingAdvisingReminder,
  sendAdvisingReminders, startAdvisingReminderScheduler };
