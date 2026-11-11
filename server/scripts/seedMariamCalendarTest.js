// Targeted Google Calendar test data. Preview by default; use --apply to write.
// Reuses catalogue courses and preserves Mariam's registrations in other terms.
const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '../.env'), quiet: true });
const mongoose = require('mongoose');
const User = require('../src/models/User');
const Term = require('../src/models/Term');
const CourseOffering = require('../src/models/CourseOffering');
const CourseRegistration = require('../src/models/CourseRegistration');
const AdvisingScheduleDraft = require('../src/models/AdvisingScheduleDraft');
require('../src/models/Course');
const { withCalendarLock } = require('../src/services/calendarLockService');
const { buildScheduleEvents, loadProcessedSchedule } = require('../src/services/calendarScheduleService');

const COURSE_CODES = ['CSEN 701', 'DMET 702', 'DMET 703'];

async function plan(session = null) {
  const students = await User.find({ fullName: /^mariam\s+sherif$/i, studentId: '64-20004',
    role: 'Advising Student', isActive: true }).session(session).lean();
  if (students.length !== 1) throw new Error('Expected exactly one active Mariam Sherif, student 64-20004.');
  const student = students[0];
  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const term = await Term.findOne({ termStart: { $lte: now },
    $or: [{ termEnd: { $gte: now } }, { termEnd: today }] }).sort({ termStart: -1 }).session(session).lean();
  if (!term) throw new Error('No current academic term exists.');
  const registrations = await CourseRegistration.find({ student: student._id, status: 'registered', academicResult: null })
    .populate({ path: 'offering', populate: { path: 'course' } }).session(session).lean();
  const sources = COURSE_CODES.map((code) => {
    const registration = registrations.find((item) => item.offering?.course?.code === code
      && String(item.term) !== String(term._id));
    if (!registration) throw new Error(`No existing source registration for ${code}.`);
    const assigned = new Set(registration.assignedSlots.map(String));
    const slots = registration.offering.slots.filter((slot) => assigned.has(String(slot._id)));
    if (!slots.length || slots.length !== assigned.size) throw new Error(`Invalid source assignments for ${code}.`);
    return { course: registration.offering.course, offering: registration.offering, slots };
  });
  const current = registrations.filter((item) => String(item.term) === String(term._id));
  if (current.some((item) => !COURSE_CODES.includes(item.offering?.course?.code))) {
    throw new Error('Mariam already has other current-term courses; refusing to replace her schedule.');
  }
  const draft = await AdvisingScheduleDraft.findOne({ student: student._id }).session(session).lean();
  if (draft && (draft.courses || []).some((course) => !COURSE_CODES.includes(course.courseCode))) {
    throw new Error('Mariam has a different advising draft; refusing to overwrite it.');
  }
  const allSlots = sources.flatMap((source) => source.slots);
  for (let i = 0; i < allSlots.length; i += 1) {
    for (let j = i + 1; j < allSlots.length; j += 1) {
      const a = allSlots[i]; const b = allSlots[j];
      if (a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime) {
        throw new Error('Source classes overlap; choose a different test schedule.');
      }
    }
  }
  // Check date/time validity and recurrence generation before writing anything.
  buildScheduleEvents(student._id, term, sources.map((source) => ({
    assignedSlots: source.slots.map((slot) => slot._id), offering: { ...source.offering, term: term._id },
  })));
  return { student, term, sources, draft };
}

async function applyPlan(expected) {
  return withCalendarLock(expected.student._id, async (operation) => {
    await operation.renew();
    return mongoose.connection.transaction(async (session) => {
      const prepared = await plan(session);
      const { student, term, sources } = prepared;
      if (String(term._id) !== String(expected.term._id)) throw new Error('The selected term changed. Preview again.');
      const summaries = [];
      for (const source of sources) {
        let offering = await CourseOffering.findOne({ term: term._id, course: source.course._id }).session(session);
        if (!offering) {
          [offering] = await CourseOffering.create([{
            course: source.course._id, term: term._id, published: true,
            instructors: source.offering.instructors,
            eligibleGroups: [{ major: student.major, semester: student.currentSemester }],
            // One test seat prevents these fixture slots from attracting other assignments.
            slots: source.slots.map(({ type, groupNumber, day, startTime, endTime, room }) => ({
              type, groupNumber, day, startTime, endTime, room, maxCapacity: 1, assignedCount: 0,
            })),
          }], { session });
        }
        if (!offering.published) throw new Error(`An unpublished ${source.course.code} offering already exists.`);
        const chosen = source.slots.map((desired) => offering.slots.find((slot) =>
          ['type', 'groupNumber', 'day', 'startTime', 'endTime', 'room'].every((key) => slot[key] === desired[key])));
        if (chosen.some((slot) => !slot)) throw new Error(`Existing ${source.course.code} slots differ from the preview.`);
        const existing = await CourseRegistration.findOne({ student: student._id, offering: offering._id }).session(session);
        if (existing) {
          const ids = new Set(existing.assignedSlots.map(String));
          if (existing.status !== 'registered' || existing.academicResult || ids.size !== chosen.length
            || chosen.some((slot) => !ids.has(String(slot._id)))) {
            throw new Error(`Refusing to overwrite an existing ${source.course.code} registration.`);
          }
        } else {
          for (const slot of chosen) {
            if (slot.assignedCount >= slot.maxCapacity) throw new Error(`${source.course.code} has no free test seats.`);
            slot.assignedCount += 1;
          }
          await offering.save({ session });
          await CourseRegistration.create([{ student: student._id, offering: offering._id,
            term: term._id, assignedSlots: chosen.map((slot) => slot._id), status: 'registered' }], { session });
        }
        summaries.push({ code: source.course.code, name: source.course.name, sessions: chosen.length });
      }
      // Use a field update so GPA/role/password save hooks are not part of this fixture.
      await User.updateOne({ _id: student._id }, { $set: { scheduleStatus: 'Processed', workflowStatus: 'Processed' },
        $unset: { blockingStep: 1 } }, { session });
      if (!student.advisor) throw new Error('Mariam needs her existing advisor to create a consistent processed draft.');
      await AdvisingScheduleDraft.findOneAndUpdate({ student: student._id }, { $set: {
        advisor: student.advisor, status: 'Processed', processedAt: new Date(), blockingStep: null,
        courses: sources.map(({ course }) => ({ course: course._id, courseCode: course.code,
          courseName: course.name, category: course.type === 'huma' ? 'huma' : 'core', creditHours: course.creditHours })),
      } }, { upsert: true, runValidators: true, session });
      await operation.renew();
      return { student: student.fullName, studentId: student.studentId, term: `${term.name} ${term.academicYear}`,
        courses: summaries, weeklySessions: summaries.reduce((sum, course) => sum + course.sessions, 0) };
    });
  });
}

async function main() {
  await mongoose.connect((process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/acl-team').trim(), {
    serverSelectionTimeoutMS: 10000, autoIndex: false, autoCreate: false,
  });
  try {
    const prepared = await plan();
    if (!process.argv.includes('--apply')) {
      console.log(JSON.stringify({ mode: 'PREVIEW', student: prepared.student.fullName,
        studentId: prepared.student.studentId, term: `${prepared.term.name} ${prepared.term.academicYear}`,
        courses: prepared.sources.map(({ course, slots }) => ({ code: course.code, name: course.name, sessions: slots.length })),
        weeklySessions: prepared.sources.reduce((sum, source) => sum + source.slots.length, 0) }, null, 2));
      return;
    }
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    if (!hello.setName && hello.msg !== 'isdbgrid') throw new Error('This targeted seed requires MongoDB transaction support.');
    const result = await applyPlan(prepared);
    const savedStudent = await User.findById(prepared.student._id);
    const verified = await loadProcessedSchedule(savedStudent);
    if (verified.events.length !== result.weeklySessions) throw new Error('Saved event count differs from the test plan.');
    console.log(JSON.stringify({ mode: 'APPLIED', ...result, verifiedRecurringEvents: verified.events.length,
      teachingStart: prepared.term.teachingStart, teachingEnd: prepared.term.teachingEnd }, null, 2));
  } finally {
    await mongoose.disconnect();
  }
}

main().catch((error) => {
  console.error('Test schedule setup failed:', error.name === 'Error' ? error.message : error.name);
  process.exitCode = 1;
});
