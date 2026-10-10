// By default preserve GPA numbers and update only classification and standing.
// Add --recalculate to derive GPA from graded course registrations first.
// Preview: node scripts/migrateGermanGpa.js
// Apply:   node scripts/migrateGermanGpa.js --apply
// Optional DNS override for Atlas SRV lookup: --dns=1.1.1.1,8.8.8.8
require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const mongoose = require('mongoose');
const User = require('../src/models/User');
const ROLES = require('../src/constants/roles');
const { classifyGpa, validGpa } = require('../src/constants/grading');
const { calculateGpa } = require('../src/utils/calculateGpa');
const CourseRegistration = require('../src/models/CourseRegistration');
require('../src/models/CourseOffering');
require('../src/models/Course');

async function migrate() {
  const uri = process.env.MONGO_URI?.trim();
  if (!uri) throw new Error('MONGO_URI is required; migration does not fall back to another database');
  const dnsOption = process.argv.find((arg) => arg.startsWith('--dns='));
  if (dnsOption) require('dns').setServers(dnsOption.slice(6).split(','));
  await mongoose.connect(uri, { serverSelectionTimeoutMS:10000, connectTimeoutMS:8000 });
  const apply = process.argv.includes('--apply');
  const recalculate = process.argv.includes('--recalculate');
  const session = await mongoose.startSession();
  let report;
  async function run() {
    const users = await User.find({ role: { $in: [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT] } }).session(session);
    const changes = [], missingGpa = [], noRecordedGrades = [];
    const recordsByStudent = new Map();
    if (recalculate) {
      const records = await CourseRegistration.find({
        student: { $in: users.map((user) => user._id) },
        academicResult: { $in: ['passed', 'failed', 'unattended'] },
      }).session(session)
        .populate('term', 'termStart')
        .populate({ path: 'offering', populate: { path: 'course', select: 'code creditHours' } })
        .lean();
      for (const record of records) {
        const key = String(record.student);
        if (!recordsByStudent.has(key)) recordsByStudent.set(key, []);
        recordsByStudent.get(key).push(record);
      }
    }
    for (const user of users) {
      const calculated = recalculate ? calculateGpa(recordsByStudent.get(String(user._id)) || []) : null;
      if (recalculate && calculated.gpa == null) noRecordedGrades.push(user.studentId);
      const gpa = calculated?.gpa ?? user.gpa;
      if (gpa == null) { missingGpa.push(user.studentId); continue; }
      if (!validGpa(gpa)) throw new Error(`Invalid GPA on student ${user.studentId}`);
      const classification = classifyGpa(gpa);
      if (user.gpa === gpa && user.role === classification.role && user.academicStanding === classification.academicStanding) continue;
      changes.push({
        studentId: user.studentId, previousGpa: user.gpa ?? null, gpa,
        ...(calculated ? { gradedCourses: calculated.gradedCourses, totalCredits: calculated.totalCredits } : {}),
        previousRole: user.role, ...classification,
      });
      if (apply) {
        Object.assign(user, classification, { gpa });
        await user.save({ session });
        if (user.gpa !== gpa) throw new Error('GPA changed unexpectedly');
      }
    }
    report = { applied: apply, recalculatedFromGrades: recalculate, students: users.length, changes, missingGpa, ...(recalculate ? { noRecordedGrades } : {}) };
  }
  try {
    if (apply) await session.withTransaction(run);
    else await run();
    console.log(JSON.stringify(report, null, 2));
  } finally { await session.endSession(); }
}

migrate().catch((error) => {
  // Never print a connection URI or credentials from driver errors.
  console.error(`GPA migration failed (${error.name}${error.code ? `, ${error.code}` : ''}). No partial transaction was committed.`);
  process.exitCode = 1;
}).finally(() => mongoose.disconnect());
