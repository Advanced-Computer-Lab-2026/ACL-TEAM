const bcrypt = require('bcryptjs');
const User = require('../../src/models/User');
const Term = require('../../src/models/Term');
const Draft = require('../../src/models/AdvisingScheduleDraft');
const Notification = require('../../src/models/Notification');

const PASSWORD = 'ReminderTest123!';
async function seedReminderFixture(now = new Date()) {
  await Promise.all([User.deleteMany({}), Term.deleteMany({}), Draft.deleteMany({}), Notification.deleteMany({})]);
  const password = await bcrypt.hash(PASSWORD, 4);
  const [advisor, otherAdvisor, coordinator, inactiveAdvisor, administrator] = await User.insertMany([
    { fullName: 'Omar Advisor', email: 'advisor@guc.edu.eg', role: 'Advisor' },
    { fullName: 'Nora Advisor', email: 'other@guc.edu.eg', role: 'Advisor' },
    { fullName: 'Salma Coordinator', email: 'coordinator@guc.edu.eg', role: 'Coordinator' },
    { fullName: 'Inactive Advisor', email: 'inactive@guc.edu.eg', role: 'Advisor', isActive: false },
    { fullName: 'Test Administrator', email: 'admin@guc.edu.eg', role: 'Administrator' },
  ].map((user) => ({ ...user, password })));
  const names = ['Ada Open', 'Basil Not Started', 'Clara Processed', 'Dina Other Advisor',
    'Evan Unassigned', 'Farah Inactive Enrollment', 'Gina Deactivated', 'Hana Normal', 'Iris Reassigned', 'Jana Inactive Advisor'];
  const students = await User.insertMany(names.map((fullName, i) => ({
    fullName, password, email: `student${i}@student.guc.edu.eg`, studentId: `70-${String(i + 1).padStart(5, '0')}`,
    role: i === 7 ? 'Normal Student' : 'Advising Student', gpa: i === 7 ? 1.2 : 4,
    major: 'CS', faculty: 'MET', currentSemester: 5,
    advisor: i === 4 ? undefined : i === 9 ? inactiveAdvisor._id : [3, 8].includes(i) ? otherAdvisor._id : advisor._id,
    isActive: i !== 6, enrollmentStatus: i === 5 ? 'inactive' : 'active',
  })));
  const [open, notStarted, processed, other, unassigned, inactive, deactivated, normal, reassigned] = students;
  await Draft.insertMany([
    { student: open._id, advisor: advisor._id, status: 'Draft' },
    { student: processed._id, advisor: advisor._id, status: 'Processed' },
    { student: other._id, advisor: otherAdvisor._id, status: 'Ready for Student Review' },
    // Intentionally stale draft owner: the current assignment must win.
    { student: reassigned._id, advisor: advisor._id, status: 'Reopened' },
  ]);
  const deadline = new Date(now.getTime() + 3 * 86400000);
  const term = await Term.create({ academicYear: `${now.getUTCFullYear()}/${now.getUTCFullYear() + 1}`, name: 'Winter',
    termStart: new Date(now.getTime() - 86400000), termEnd: new Date(now.getTime() + 120 * 86400000),
    teachingStart: now, teachingEnd: new Date(now.getTime() + 100 * 86400000),
    advisingDeadline: deadline, swapDeadline: deadline });
  return { advisor, otherAdvisor, coordinator, inactiveAdvisor, administrator, term,
    open, notStarted, processed, other, unassigned, inactive, deactivated, normal, reassigned };
}
module.exports = { seedReminderFixture, PASSWORD };
