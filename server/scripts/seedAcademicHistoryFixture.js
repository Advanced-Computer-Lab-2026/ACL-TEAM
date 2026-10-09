// Seeds isolated Req 54/61 browser-test data into a dedicated local database.
// This deliberately ignores server/.env and never writes to the application database.
const mongoose = require('mongoose');
const bcrypt = require('bcryptjs');
const Course = require('../src/models/Course');
const CourseOffering = require('../src/models/CourseOffering');
const CourseRegistration = require('../src/models/CourseRegistration');
const Term = require('../src/models/Term');
const User = require('../src/models/User');
const ROLES = require('../src/constants/roles');
const courses = require('../src/data/courses');

const FIXTURE_URI = 'mongodb://127.0.0.1:27017/acl-team-req54-61-fixtures';
const FIXTURE_PASSWORD = 'Fixture123!';
const FIXTURE_ACCOUNTS = {
  advisor: {
    email: 'req54-61.advisor@guc.edu.eg',
    fullName: 'Req 54/61 Fixture Advisor',
    role: ROLES.ADVISOR,
  },
  coordinator: {
    email: 'req54-61.coordinator@guc.edu.eg',
    fullName: 'Req 54/61 Fixture Coordinator',
    role: ROLES.COORDINATOR,
  },
  student: {
    email: 'req54-61.student@student.guc.edu.eg',
    fullName: 'Req 54/61 Fixture Student',
    role: ROLES.ADVISING_STUDENT,
    studentId: '26-99999',
    faculty: 'MET',
    major: 'CS',
    gpa: 2.75,
    studyGroup: '5th',
    currentSemester: 5,
    academicStanding: 'Good Academic Standing',
    enrollmentStatus: 'active',
  },
};

function termDates(start, end) {
  return {
    termStart: start,
    termEnd: end,
    teachingStart: start,
    teachingEnd: end,
    advisingDeadline: end,
    swapDeadline: end,
  };
}

function dateAtOffset(now, days) {
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
}

async function ensureAccount(account, passwordHash, extra = {}) {
  return User.findOneAndUpdate(
    { email: account.email },
    {
      $set: {
        ...account,
        ...extra,
        password: passwordHash,
        isActive: true,
      },
    },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
  );
}

async function ensureTerm(academicYear, name, dates) {
  return Term.findOneAndUpdate(
    { academicYear, name },
    { $set: { academicYear, name, ...dates } },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
  );
}

async function ensureOffering(course, term) {
  return CourseOffering.findOneAndUpdate(
    { course: course._id, term: term._id },
    {
      $set: {
        course: course._id,
        term: term._id,
        published: false,
        instructors: [],
        eligibleGroups: [{ major: 'CS', semester: 5 }],
        slots: [],
      },
    },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
  );
}

async function ensureRegistration(student, offering, term, outcome) {
  return CourseRegistration.findOneAndUpdate(
    { student: student._id, offering: offering._id },
    {
      $set: {
        student: student._id,
        offering: offering._id,
        term: term._id,
        assignedSlots: [],
        status: 'registered',
        academicResult: outcome.academicResult,
        grade: outcome.grade,
        removalApproval: outcome.removalApproval || {
          approved: false,
          approvedBy: null,
          approvedAt: null,
          reason: '',
        },
      },
    },
    { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
  );
}

async function seed() {
  await mongoose.connect(FIXTURE_URI);

  const now = new Date();
  const year = now.getUTCFullYear();
  const academicYear = `${year}/${year + 1}`;
  const previousAcademicYear = `${year - 1}/${year}`;
  const [fallTerm, springTerm, currentTerm] = await Promise.all([
    ensureTerm(
      previousAcademicYear,
      'Winter',
      termDates(dateAtOffset(now, -420), dateAtOffset(now, -330))
    ),
    ensureTerm(
      previousAcademicYear,
      'Spring',
      termDates(dateAtOffset(now, -300), dateAtOffset(now, -210))
    ),
    ensureTerm(
      academicYear,
      'Winter',
      termDates(dateAtOffset(now, -14), dateAtOffset(now, 90))
    ),
  ]);

  const courseOperations = courses.map((course) => ({
    updateOne: {
      filter: { code: course.code },
      update: { $set: course },
      upsert: true,
    },
  }));
  await Course.bulkWrite(courseOperations);

  const [advisor, coordinator] = await Promise.all([
    ensureAccount(FIXTURE_ACCOUNTS.advisor, await bcrypt.hash(FIXTURE_PASSWORD, 10)),
    ensureAccount(FIXTURE_ACCOUNTS.coordinator, await bcrypt.hash(FIXTURE_PASSWORD, 10)),
  ]);
  const student = await ensureAccount(
    FIXTURE_ACCOUNTS.student,
    await bcrypt.hash(FIXTURE_PASSWORD, 10),
    { advisor: advisor._id }
  );

  const byCode = new Map(
    (await Course.find({ code: { $in: ['CSEN 102', 'CSEN 202', 'CSEN 301', 'CSEN 403', 'CSEN 501'] } }))
      .map((course) => [course.code, course])
  );
  const assignments = [
    { code: 'CSEN 102', term: fallTerm, academicResult: 'passed', grade: 'A' },
    { code: 'CSEN 202', term: springTerm, academicResult: 'failed', grade: 'F' },
    { code: 'CSEN 301', term: springTerm, academicResult: 'unattended' },
    {
      code: 'CSEN 403',
      term: springTerm,
      academicResult: 'failed',
      grade: 'F',
      removalApproval: {
        approved: true,
        approvedBy: coordinator._id,
        approvedAt: now,
        reason: 'Fixture scenario: approved removal',
      },
    },
    { code: 'CSEN 501', term: currentTerm },
  ];

  for (const assignment of assignments) {
    const course = byCode.get(assignment.code);
    if (!course) throw new Error(`Required fixture course is missing from the catalogue: ${assignment.code}`);
    const offering = await ensureOffering(course, assignment.term);
    await ensureRegistration(student, offering, assignment.term, assignment);
  }

  console.log(`Fixture database: ${mongoose.connection.name}`);
  console.log('Fixture accounts (password for all: Fixture123!):');
  console.log(`  Advisor: ${FIXTURE_ACCOUNTS.advisor.email}`);
  console.log(`  Coordinator: ${FIXTURE_ACCOUNTS.coordinator.email}`);
  console.log(`  Advising Student: ${FIXTURE_ACCOUNTS.student.email}`);
  console.log('Created/updated only the dedicated Req 54/61 fixture accounts and related records.');
}

seed()
  .catch((err) => {
    console.error('Could not seed the local Req 54/61 fixture:', err.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
