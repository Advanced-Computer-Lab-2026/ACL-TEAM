const bcrypt = require('bcryptjs');
const User = require('../../src/models/User');
const Draft = require('../../src/models/AdvisingScheduleDraft');
const Action = require('../../src/models/WorkflowAction');
const Notification = require('../../src/models/Notification');

module.exports = async function seedScheduleHistoryFixture() {
  await Promise.all([User, Draft, Action, Notification].map((model) => model.deleteMany({})));
  const password = await bcrypt.hash('HistoryTest123!', 4);
  const [coordinator, administrator, advisor, otherAdvisor, student, otherStudent, normal] = await User.insertMany([
    { fullName: 'Salma Coordinator', email: 'coordinator@guc.edu.eg', role: 'Coordinator' },
    { fullName: 'Mariam Administrator', email: 'admin@guc.edu.eg', role: 'Administrator' },
    { fullName: 'Dr. Omar Hassan', email: 'advisor@guc.edu.eg', role: 'Advisor' },
    { fullName: 'Dr. Nora Adel', email: 'nora@guc.edu.eg', role: 'Advisor' },
    { fullName: 'Farah History', email: 'farah@student.guc.edu.eg', studentId: '70-12001', role: 'Advising Student', faculty: 'MET', major: 'CS' },
    { fullName: 'Hana History', email: 'hana@student.guc.edu.eg', studentId: '70-12002', role: 'Advising Student', faculty: 'MET', major: 'CS' },
    { fullName: 'Ali Normal', email: 'ali@student.guc.edu.eg', studentId: '70-12003', role: 'Normal Student' },
  ].map((doc) => ({ ...doc, password })));
  await User.updateMany({ _id: { $in: [student._id, otherStudent._id] } }, { advisor: advisor._id });
  await Draft.create({ student: student._id, advisor: advisor._id });
  return { coordinator, administrator, advisor, otherAdvisor, student, otherStudent, normal };
};
