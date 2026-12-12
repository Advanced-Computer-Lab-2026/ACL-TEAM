// Demo data for the request turnaround tracker: two pending requests submitted several days ago,
// so the tracker has overdue requests to show and escalate. Requests made through the app are
// always "just submitted", which is why these two are written directly with an earlier date.
// Run from server/ after the normal seed:  node scripts/seedTurnaroundDemo.js
// Only touches its own data: both requests have a reason starting with "[Turnaround demo]".
// Running it again replaces them. Add --remove to delete them (and their escalation notifications).
const DEMO = '[Turnaround demo]';
const DAY = 24 * 60 * 60 * 1000;

async function removeDemo({ ExitExamRequest, MandatoryCourseRemovalRequest, Notification }) {
  const filter = { reason: { $regex: '^\\[Turnaround demo\\]' } };
  const old = [
    ...await ExitExamRequest.find(filter).select('_id').lean(),
    ...await MandatoryCourseRemovalRequest.find(filter).select('_id').lean(),
  ];
  for (const request of old) {
    await Notification.deleteMany({ reminderKey: { $regex: `^turnaround:[a-z_]+:${request._id}:` } });
  }
  const exams = await ExitExamRequest.deleteMany(filter);
  const removals = await MandatoryCourseRemovalRequest.deleteMany(filter);
  return (exams.deletedCount || 0) + (removals.deletedCount || 0);
}

// Uses each student's own failed course, so the requests make sense if the Coordinator decides them.
async function createDemo({ User, CourseRegistration, ExitExamRequest, MandatoryCourseRemovalRequest }, now = new Date()) {
  const students = await User.find({ role: 'Advising Student', isActive: { $ne: false }, advisor: { $ne: null } })
    .select('_id fullName studentId advisor').sort({ studentId: 1 }).lean();
  const created = [];
  for (const student of students) {
    if (created.length === 2) break;
    const failed = (await CourseRegistration.find({ student: student._id, academicResult: 'failed' })
      .populate({ path: 'offering', select: 'course', populate: { path: 'course', select: 'code' } }).lean())
      .find((registration) => registration.offering?.course?.code);
    if (!failed) continue;
    const course = failed.offering.course;
    if (!created.length) {
      const submitted = new Date(now.getTime() - 5 * DAY);
      await ExitExamRequest.create({ student: student._id, advisor: student.advisor, courseCode: course.code, status: 'Pending',
        reason: `${DEMO} ${course.code} is the last failed course before graduation.`,
        history: [{ status: 'Pending', by: student.advisor, note: 'Submitted', at: submitted }], createdAt: submitted, updatedAt: submitted });
      created.push(`Exit-exam request for ${student.fullName} (${student.studentId}), ${course.code}, submitted 5 days ago`);
    } else {
      const submitted = new Date(now.getTime() - 3 * DAY);
      await MandatoryCourseRemovalRequest.create({ student: student._id, advisor: student.advisor, course: course._id, courseCode: course.code,
        reasonType: 'First makeup eligibility', reason: `${DEMO} The student is eligible for the first makeup of ${course.code}.`,
        status: 'Pending', submittedAt: submitted, updatedAt: submitted });
      created.push(`Mandatory-course removal request for ${student.fullName} (${student.studentId}), ${course.code}, submitted 3 days ago`);
    }
  }
  return created;
}

module.exports = { createDemo, removeDemo };

if (require.main === module) {
  require('dotenv').config();
  const mongoose = require('mongoose');
  const connectDB = require('../src/config/db');
  const models = Object.fromEntries(['User', 'CourseRegistration', 'ExitExamRequest', 'MandatoryCourseRemovalRequest', 'Notification', 'CourseOffering', 'Course']
    .map((name) => [name, require(`../src/models/${name}`)]));
  (async () => {
    try {
      await connectDB();
      console.log(`Removed ${await removeDemo(models)} old turnaround demo request(s).`);
      if (!process.argv.includes('--remove')) {
        const created = await createDemo(models);
        console.log(created.length ? `Created:\n  ${created.join('\n  ')}` : 'No advising student with an advisor and a failed course was found. Run the normal seed first.');
        console.log('Open Coordinator > Request turnaround and choose "Check for overdue requests".');
      }
    } catch (err) {
      console.error('Turnaround demo seed failed:', err.message);
      process.exitCode = 1;
    } finally {
      await mongoose.disconnect();
    }
  })();
}
