// Fills MongoDB with the demo data. Run with: npm run seed
// WARNING: replaces users, courses, terms, offerings and registrations.
require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('./config/db');
const User = require('./models/User');
const Course = require('./models/Course');
const AdvisingSystemAdvisor = require('./models/AdvisingSystemAdvisor');
const courses = require('./data/courses');
const Term = require('./models/Term');
const CourseOffering = require('./models/CourseOffering');
const CourseRegistration = require('./models/CourseRegistration');
const StandardScheduleGroup = require('./models/StandardScheduleGroup');
const Notification = require('./models/Notification');
const { admin, coordinator, advisors, advisingStudents, normalStudents } = require('./data/users');
const { calculateGpa } = require('./utils/calculateGpa');
const { buildDemoNotifications } = require('./data/notifications');
const { CURRENT_ACADEMIC_YEAR_START, courseSemester, coursesForSemester, termDetails, buildAcademicHistory } = require('./data/academicHistory');

const PASSWORD = 'Password123!';
// Set each student's starting wallet balance here before running the seed.
// Keys are student IDs; students without an entry default to 0.
const STUDENT_WALLET_BALANCES = {
  '64-20001': 0, // Omar Hassan
  '64-20002': 0, // Salma Adel
  '64-20003': 0, // Youssef Nabil
  '64-20004': 0, // Mariam Sherif
  '64-20005': 0, // Ahmed Tarek
  '64-20006': 0, // Nour Ibrahim
  '64-20007': 2200, // Karim Mostafa
  '64-20008': 0, // Farah Emad
  '64-20009': 0, // Hana Wael
  '64-20010': 0, // Mostafa Saeed
  '64-30001': 0, // Rana Khaled
  '64-30002': 0, // Ziad Amr
};

// Req 6 - workflow statuses and blocking steps per student type. Only "Schedule Assigned" is
// set by an action today (assigning a normal student to a standard schedule group); the other
// statuses come from sprint 2 actions, so they are seeded here. Students are given different
// statuses in seed order so every stage of the workflow appears in the demo data.
const ADVISING_WORKFLOW = [
  ['Draft', 'Advisor is preparing the draft schedule'],
  ['Ready for Student Review', 'Student must review the draft schedule'],
  ['Change Request Pending', 'Advisor must respond to the change request'],
  ['Pending Approval', 'Waiting for coordinator approval'],
  ['Awaiting Payment Choice', 'Student must choose a payment option'],
  ['Not Started', 'Advisor has not started the draft schedule'],
  ['Deferred to Next Installment', null],
  ['Ready to Process', 'Waiting for the schedule to be processed'],
  ['Processed', null],
  ['Reopened', 'Advisor must revise the reopened schedule'],
];
const NORMAL_WORKFLOW = [
  ['Swap Request Open', 'Waiting for a matching swap partner'],
  ['Schedule Assigned', null],
  ['Swap Completed', null],
  ['Swap Withdrawn', null],
  ['Swap Expired', null],
];

function previewSeed() {
  const students = [...advisingStudents, ...normalStudents];
  console.table(students.map((student) => {
    const results = buildAcademicHistory(student, courses);
    const completedYears = new Set(results.map((result) => result.term.academicYear));
    const passedCodes = new Set(results.filter((result) => result.academicResult === 'passed')
      .map((result) => result.offering.course.code));
    return {
      studentId: student.studentId,
      student: student.fullName,
      semester: student.currentSemester,
      gpa: calculateGpa(results).gpa.toFixed(1),
      role: student.role,
      attendedYears: completedYears.size + 1,
      completedResults: results.length,
      mandatoryCourses: [...new Set(results.filter((result) => result.grade === 'F'
        && !passedCodes.has(result.offering.course.code)).map((result) => result.offering.course.code))].join(', '),
      currentCourses: coursesForSemester(student, student.currentSemester, courses).length,
      walletBalance: STUDENT_WALLET_BALANCES[student.studentId] ?? 0,
    };
  }));
}

async function seed() {
  await connectDB();
  await Promise.all([
    User.deleteMany({}),
    Course.deleteMany({}),
    AdvisingSystemAdvisor.deleteMany({}),
    Term.deleteMany({}),
    CourseOffering.deleteMany({}),
    CourseRegistration.deleteMany({}),
    StandardScheduleGroup.deleteMany({}),
    Notification.deleteMany({}),
  ]);

  const createdCourses = await Course.insertMany(courses);

  const createdAdvisors = [];
  const createdStaff = [];
  for (const u of [admin, coordinator, ...advisors]) {
    const doc = await User.create({ ...u, password: PASSWORD });
    createdStaff.push(doc);
    if (u.role === 'Advisor') createdAdvisors.push(doc);
  }

  // The 5 existing advisors are already part of the advising system
  await AdvisingSystemAdvisor.insertMany(
    createdAdvisors.map((a) => ({ advisor: a._id, inAdvisingSystem: true, addedAt: new Date() }))
  );

  const createdStudents = [];
  for (const { advisorIndex, ...s } of advisingStudents) {
    createdStudents.push(await User.create({
      ...s,
      password: PASSWORD,
      advisor: createdAdvisors[advisorIndex]._id,
      walletBalance: STUDENT_WALLET_BALANCES[s.studentId] ?? 0,
    }));
  }
  for (const { advisorIndex, ...s } of normalStudents) {
    createdStudents.push(await User.create({
      ...s,
      password: PASSWORD,
      ...(Number.isInteger(advisorIndex) ? { advisor: createdAdvisors[advisorIndex]._id } : {}),
      walletBalance: STUDENT_WALLET_BALANCES[s.studentId] ?? 0,
    }));
  }

  // Each cohort's entry year is derived from its current semester, ending in
  // the current 2026/2027 year. Current enrollments remain ungraded.
  const historyTerms = new Map();
  const historyOfferings = new Map();
  let historyRegistrations = 0;
  for (const student of createdStudents) {
    const results = buildAcademicHistory(student, createdCourses);
    for (const result of results) {
      const details = result.term;
      const termKey = `${details.academicYear}:${details.name}`;
      if (!historyTerms.has(termKey)) {
        historyTerms.set(termKey, await Term.create(details));
      }
      const historyTerm = historyTerms.get(termKey);
      const course = result.offering.course;
      const offeringKey = `${termKey}:${course._id}`;
      if (!historyOfferings.has(offeringKey)) {
        historyOfferings.set(offeringKey, await CourseOffering.create({
          course: course._id,
          term: historyTerm._id,
          published: false,
          eligibleGroups: (course.majors || []).map((major) => ({
            major,
            semester: courseSemester(course, major),
          })),
          instructors: ['Historical course offering'],
        }));
      }
      await CourseRegistration.create({
        student: student._id,
        offering: historyOfferings.get(offeringKey)._id,
        term: historyTerm._id,
        academicResult: result.academicResult,
        grade: result.grade,
      });
      historyRegistrations += 1;
    }
    student.gpa = calculateGpa(results).gpa;
    await student.save();
  }

  // One current term, with a published offering (lecture/tutorial/lab slots) for every
  // course that has a recommended semester.
  const term = await Term.create({
    ...termDetails(CURRENT_ACADEMIC_YEAR_START, 'Winter'),
    teachingStart: new Date('2026-09-20'), teachingEnd: new Date('2027-01-10'),
    advisingDeadline: new Date('2026-12-31'), swapDeadline: new Date('2026-12-31'),
  });

  const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
  const TIMES = [['08:15', '09:45'], ['10:00', '11:30'], ['11:45', '13:15'], ['13:30', '15:00']];
  const INSTRUCTORS = ['Dr. Ahmed Hassan', 'Dr. Mona Ibrahim', 'Dr. Karim Adel', 'Dr. Sara Nabil'];
  const offeringByCourse = new Map();
  let n = 0;
  for (const course of createdCourses) {
    if (!course.recommendedSemester) continue;
    const slots = [];
    let sessionIndex = 0;
    for (const [type, hours] of [['Lecture', course.lectureHours], ['Tutorial', course.tutorialHours], ['Lab', course.labHours]]) {
      if (!hours) continue;
      const [startTime, endTime] = TIMES[(n + sessionIndex) % TIMES.length];
      slots.push({
        type, groupNumber: 1, day: DAYS[(n + sessionIndex * 2) % DAYS.length],
        startTime, endTime,
        room: `${type === 'Lab' ? 'Lab' : type === 'Lecture' ? 'H' : 'C'}${3 + (n % 7)}.${10 + (n % 20)}`,
        maxCapacity: 300, assignedCount: 0,
      });
      const [alternateStart, alternateEnd] = TIMES[(n + sessionIndex + 1) % TIMES.length];
      slots.push({
        type, groupNumber: 2, day: DAYS[(n + sessionIndex * 2 + 1) % DAYS.length],
        startTime: alternateStart, endTime: alternateEnd,
        room: `${type === 'Lab' ? 'Lab' : type === 'Lecture' ? 'H' : 'C'}${3 + (n % 7)}.${30 + (n % 20)}`,
        maxCapacity: 300, assignedCount: 0,
      });
      sessionIndex += 1;
    }
    n += 1;
    offeringByCourse.set(String(course._id), await CourseOffering.create({
      course: course._id, term: term._id, published: true, slots,
      instructors: [INSTRUCTORS[n % INSTRUCTORS.length], `TA ${INSTRUCTORS[(n + 1) % INSTRUCTORS.length].replace('Dr. ', '')}`],
      eligibleGroups: (course.majors || []).flatMap((major) => course.type === 'elective'
        ? [{ major, semester: 9 }, { major, semester: 10 }]
        : [{ major, semester: courseSemester(course, major) }]),
    }));
  }

  // Normal-student cohorts receive published standard templates. A
  // coordinator can later reassign either student through the assignment API.
  const standardGroups = new Map();
  for (const student of createdStudents.filter((item) => item.role === 'Normal Student')) {
    const key = `${student.major}:${student.currentSemester}`;
    if (standardGroups.has(key)) continue;
    const coursesForGroup = (groupNumber) => [...offeringByCourse.values()]
      .filter((offering) => offering.eligibleGroups.some((eligible) =>
        eligible.major === student.major && eligible.semester === student.currentSemester))
      .filter((offering) => createdCourses.find((course) =>
        String(course._id) === String(offering.course))?.type !== 'elective')
      .map((offering) => ({
        offering: offering._id,
        slotIds: offering.slots.filter((slot) => slot.groupNumber === groupNumber).map((slot) => slot._id),
      }));
    const groupA = await StandardScheduleGroup.create({
      term: term._id, major: student.major, semester: student.currentSemester,
      groupNumber: 1,
      name: `${student.major} Semester ${student.currentSemester} A`, published: true, courses: coursesForGroup(1),
    });
    await StandardScheduleGroup.create({
      term: term._id, major: student.major, semester: student.currentSemester,
      groupNumber: 2,
      name: `${student.major} Semester ${student.currentSemester} B`, published: true, courses: coursesForGroup(2),
    });
    standardGroups.set(key, groupA);
  }

  // Register every student in the courses recommended for their major and semester
  let registrations = 0;
  for (const student of createdStudents) {
    const currentCourses = coursesForSemester(student, student.currentSemester, createdCourses);
    for (const course of currentCourses) {
      const offering = offeringByCourse.get(String(course._id));
      if (!offering) continue;
      if (course.majors?.length && !course.majors.includes(student.major)) continue;
      await CourseRegistration.create({
        student: student._id, offering: offering._id, term: term._id,
        assignedSlots: offering.slots.filter((slot) => slot.groupNumber === 1).map((slot) => slot._id),
        standardScheduleGroup: student.role === 'Normal Student'
          ? standardGroups.get(`${student.major}:${student.currentSemester}`)._id
          : null,
      });
      offering.slots.filter((slot) => slot.groupNumber === 1).forEach((slot) => { slot.assignedCount += 1; });
      registrations += 1;
    }
  }
  for (const offering of offeringByCourse.values()) await offering.save();
  for (const student of createdStudents.filter((item) => item.role === 'Normal Student')) {
    const group = standardGroups.get(`${student.major}:${student.currentSemester}`);
    student.standardScheduleGroup = group._id;
    student.studyGroup = group.name;
    student.scheduleStatus = 'Processed';
    await student.save();
  }

  // Roles are final once GPAs are set, so statuses are assigned per student type here.
  for (const [role, workflow] of [['Advising Student', ADVISING_WORKFLOW], ['Normal Student', NORMAL_WORKFLOW]]) {
    const group = createdStudents.filter((student) => student.role === role);
    for (const [i, student] of group.entries()) {
      const [workflowStatus, blockingStep] = workflow[i % workflow.length];
      student.workflowStatus = workflowStatus;
      student.blockingStep = blockingStep || undefined;
      await student.save();
    }
  }

  const demoNotifications = await Notification.insertMany(buildDemoNotifications({
    admin: createdStaff.find((u) => u.role === 'Administrator'),
    coordinator: createdStaff.find((u) => u.role === 'Coordinator'),
    advisors: createdAdvisors,
    students: createdStudents,
    term,
    courseCount: createdCourses.length,
    offeringCount: offeringByCourse.size,
  }));
  console.log(`Seeded ${demoNotifications.length} demo notifications.`);
  console.log(`Seeded ${historyTerms.size} history terms and ${historyRegistrations} completed course results (including failures).`);
  console.log(`Seeded 1 current term, ${offeringByCourse.size} published offerings, ${registrations} current registrations.`);

  console.log(`Seeded ${courses.length} courses, 1 admin, 1 coordinator, ${advisors.length} advisors,`);
  console.log(`${advisingStudents.length} advising students, ${normalStudents.length} normal students.`);
  console.log(`Password for every account: ${PASSWORD}`);
}

if (require.main === module) {
  if (process.argv.includes('--preview')) previewSeed();
  else seed().catch((err) => {
    console.error(`Seed failed (${err.name}).`);
    process.exitCode = 1;
  }).finally(() => mongoose.disconnect());
}

module.exports = { seed, previewSeed };
