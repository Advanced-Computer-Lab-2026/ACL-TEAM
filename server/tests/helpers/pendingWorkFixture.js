const bcrypt = require('bcryptjs');
const User = require('../../src/models/User');
const Draft = require('../../src/models/AdvisingScheduleDraft');
const Action = require('../../src/models/WorkflowAction');
const Slot = require('../../src/models/SlotChangeRequest');
const Removal = require('../../src/models/MandatoryCourseRemovalRequest');
const Term = require('../../src/models/Term');
const Course = require('../../src/models/Course');
const Offering = require('../../src/models/CourseOffering');
const Group = require('../../src/models/StandardScheduleGroup');
const Registration = require('../../src/models/CourseRegistration');
const Notification = require('../../src/models/Notification');

module.exports = async function seedPendingWorkFixture() {
  await Promise.all([User, Draft, Action, Slot, Removal, Term, Course, Offering, Group, Registration, Notification].map((model) => model.deleteMany({})));
  const password = await bcrypt.hash('WorkflowTest123!', 4);
  const [coordinator, advisor, otherAdvisor, administrator] = await User.insertMany([
    { fullName: 'Salma Coordinator', email: 'coordinator@guc.edu.eg', role: 'Coordinator' },
    { fullName: 'Dr. Omar Hassan', email: 'advisor@guc.edu.eg', role: 'Advisor' },
    { fullName: 'Dr. Nora Adel', email: 'nora@guc.edu.eg', role: 'Advisor' },
    { fullName: 'Test Administrator', email: 'admin@guc.edu.eg', role: 'Administrator' },
  ].map((doc) => ({ ...doc, password })));
  const cases = [
    ['openSwap', 'Ali Open Swap', false], ['completedSwap', 'Basma Completed Swap', false],
    ['assigned', 'Cairo Assigned', false], ['noSchedule', 'Dalia No Schedule', false],
    ['draft', 'Eman Draft', true], ['review', 'Farah Review', true], ['changes', 'Gamal Changes', true],
    ['approval', 'Hana Approval', true], ['settlement', 'Ibrahim Settlement', true],
    ['ready', 'Jana Processing', true], ['processed', 'Karim Processed', true],
    ['unassigned', 'Laila Unassigned', true], ['reopened', 'Mona Reopened', true], ['deferred', 'Nader Deferred', true],
  ];
  const students = await User.insertMany(cases.map(([key, fullName, advising], index) => ({
    fullName, password, email: `${key.toLowerCase()}@student.guc.edu.eg`, studentId: `70-${String(index + 1).padStart(5, '0')}`,
    role: advising ? 'Advising Student' : 'Normal Student', gpa: advising ? 4 : 2, currentSemester: 5, major: 'CS', faculty: 'MET',
    advisor: key === 'unassigned' ? null : index % 2 ? otherAdvisor._id : advisor._id,
    workflowStatus: 'MANUAL OVERRIDE', blockingStep: 'FORGED BLOCKER', pendingRequestType: 'FORGED REQUEST',
    isActive: key !== 'processed',
  })));
  const fixture = Object.fromEntries(cases.map(([key], index) => [key, students[index]]));
  Object.assign(fixture, { coordinator, advisor, otherAdvisor, administrator });
  const now = Date.now();
  const term = await Term.create({ academicYear: '2026/2027', name: 'Winter', termStart: new Date(now - 86400000), termEnd: new Date(now + 100 * 86400000),
    teachingStart: new Date(now), teachingEnd: new Date(now + 90 * 86400000),
    advisingDeadline: new Date(now + 20 * 86400000), swapDeadline: new Date(now + 20 * 86400000) });
  const course = await Course.create({ code: 'CSEN 501', name: 'Software Engineering', creditHours: 6, type: 'core', majors: ['CS'] });
  const offering = await Offering.create({ course: course._id, term: term._id, published: true,
    slots: [{ type: 'Lecture', groupNumber: 2, day: 'Sunday', startTime: '08:15', endTime: '09:45', room: 'C7', maxCapacity: 100 }] });
  const group = await Group.create({ name: 'CS Group 2', term: term._id, major: 'CS', semester: 5, published: true,
    courses: [{ offering: offering._id, slotIds: [offering.slots[0]._id] }] });
  await Registration.create({ student: fixture.assigned._id, offering: offering._id, term: term._id, assignedSlots: [offering.slots[0]._id] });
  const project = { course: course._id, courseCode: 'BACH 800', semester: 'Winter', creditHours: 15,
    approvalStatus: 'Pending', paymentStatus: 'Awaiting Payment Choice' };
  const drafts = [
    ['draft', 'Draft'], ['review', 'Ready for Student Review'], ['changes', 'Draft'], ['approval', 'Pending Approval'],
    ['settlement', 'Draft'], ['ready', 'Draft'], ['processed', 'Processed'], ['reopened', 'Reopened'], ['deferred', 'Draft'],
  ];
  await Draft.insertMany(drafts.map(([key, status]) => ({ student: fixture[key]._id, advisor: fixture[key].advisor, status,
    blockingStep: 'FORGED DRAFT BLOCKER', ...(['approval', 'settlement', 'ready', 'deferred'].includes(key) ? { bachelorProject: project } : {}) })));
  const action = (key, kind, state, details = {}) => Action.create({ student: fixture[key]._id, actor: advisor._id, kind, state, ...details });
  await action('openSwap', 'group_swap', 'open', { term: term._id, targetGroup: group._id, groupName: group.name });
  await action('completedSwap', 'group_swap', 'open', { term: term._id, targetGroup: group._id, groupName: group.name });
  await action('completedSwap', 'group_swap', 'completed', { term: term._id, targetGroup: group._id, groupName: group.name });
  await action('review', 'review', 'Ready for Student Review');
  for (const key of ['settlement', 'ready', 'deferred']) await action(key, 'approval', 'Approved');
  await action('ready', 'review', 'Approved');
  await action('ready', 'settlement', 'Paid');
  await action('deferred', 'settlement', 'Deferred');
  const slot = await Slot.create({ student: fixture.changes._id, advisor: advisor._id, courseCode: course.code, toGroupNumber: 2, status: 'Pending' });
  const removal = await Removal.create({ student: fixture.changes._id, advisor: advisor._id, course: course._id,
    courseCode: course.code, reasonType: 'First makeup eligibility', reason: 'Eligibility requires review', status: 'Pending' });
  return { ...fixture, term, group, slot, removal };
};
