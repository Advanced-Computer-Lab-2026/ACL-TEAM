const bcrypt = require('bcryptjs');
const User = require('../../src/models/User');
const Draft = require('../../src/models/AdvisingScheduleDraft');
const Action = require('../../src/models/WorkflowAction');
const Notification = require('../../src/models/Notification');
const Course = require('../../src/models/Course');
const Term = require('../../src/models/Term');
const Offering = require('../../src/models/CourseOffering');
const Registration = require('../../src/models/CourseRegistration');
const SlotRequest = require('../../src/models/SlotChangeRequest');
const ExtraRequest = require('../../src/models/ExtraHoursRequest');

module.exports = async function seedScheduleHistoryFixture() {
  await Promise.all([User, Draft, Action, Notification, Course, Term, Offering, Registration, SlotRequest, ExtraRequest].map((model) => model.deleteMany({})));
  const password = await bcrypt.hash('HistoryTest123!', 4);
  const [coordinator, administrator, advisor, otherAdvisor, student, otherStudent, normal] = await User.insertMany([
    { fullName: 'Salma Coordinator', email: 'coordinator@guc.edu.eg', role: 'Coordinator' },
    { fullName: 'Mariam Administrator', email: 'admin@guc.edu.eg', role: 'Administrator' },
    { fullName: 'Dr. Omar Hassan', email: 'advisor@guc.edu.eg', role: 'Advisor' },
    { fullName: 'Dr. Nora Adel', email: 'nora@guc.edu.eg', role: 'Advisor' },
    { fullName: 'Farah History', email: 'farah@student.guc.edu.eg', studentId: '70-12001', role: 'Advising Student', faculty: 'MET', major: 'CS' },
    { fullName: 'Hana History', email: 'hana@student.guc.edu.eg', studentId: '70-12002', role: 'Advising Student', faculty: 'MET', major: 'CS' },
    { fullName: 'Ali Normal', email: 'ali@student.guc.edu.eg', studentId: '70-12003', role: 'Normal Student' },
  ].map((doc) => ({ ...doc, currentSemester: 5, password })));
  await User.updateMany({ _id: { $in: [student._id, otherStudent._id] } }, { advisor: advisor._id });
  const now = Date.now();
  const term = await Term.create({ name: 'Winter', academicYear: '2026/2027', termStart: new Date(now), termEnd: new Date(now + 90 * 86400000), teachingStart: new Date(now), teachingEnd: new Date(now + 80 * 86400000), advisingDeadline: new Date(now + 86400000), swapDeadline: new Date(now + 86400000) });
  const course = await Course.create({ code: 'CSEN 501', name: 'Software', creditHours: 6, type: 'core', majors: ['CS'] });
  const offering = await Offering.create({ course: course._id, term: term._id, published: true, slots: [{ type: 'Lecture', groupNumber: 1, day: 'Sunday', startTime: '08:15', endTime: '09:45', room: 'A', maxCapacity: 10, assignedCount: 2 }] });
  for (const target of [student, otherStudent]) await Draft.create({ student: target._id, advisor: advisor._id, term: term._id,
    courses: [{ course: course._id, courseCode: course.code, courseName: course.name, category: course.type, creditHours: 6, assignedSlots: [offering.slots[0]._id] }] });
  return { coordinator, administrator, advisor, otherAdvisor, student, otherStudent, normal };
};
