// Fills MongoDB with the demo data. Run with: npm run seed
// WARNING: deletes every collection the app uses and rebuilds it.
require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('./config/db');
const formatDatabaseError = require('./utils/formatDatabaseError');
const User = require('./models/User');
const Course = require('./models/Course');
const AdvisingSystemAdvisor = require('./models/AdvisingSystemAdvisor');
const courses = require('./data/courses');
const Term = require('./models/Term');
const CourseOffering = require('./models/CourseOffering');
const CourseRegistration = require('./models/CourseRegistration');
const GraduationPlan = require('./models/GraduationPlan');
const ExitExamDecision = require('./models/ExitExamDecision');
const StandardScheduleGroup = require('./models/StandardScheduleGroup');
const Notification = require('./models/Notification');
const SlotChangeRequest = require('./models/SlotChangeRequest');
const WalletTransaction = require('./models/WalletTransaction');
const ExtraHoursRequest = require('./models/ExtraHoursRequest');
const FinancialRecord = require('./models/FinancialRecord');
const FinancialReversalRequest = require('./models/FinancialReversalRequest');
const LoginActivity = require('./models/LoginActivity');
// The sprint 2 records, cleared so every run starts from the same state.
const SPRINT_TWO_MODELS = ['AdvisingScheduleDraft', 'CalendarConnection', 'CalendarOAuthState', 'CalendarOperationLock',
  'CourseResult', 'ExitExamRequest', 'LoginActivity', 'MandatoryCourseRemovalRequest', 'ScheduleSwapRequest', 'SchedulingPreference',
  'WorkflowAction'].map((name) => require(`./models/${name}`));
const { missingSessions } = require('./utils/missingSessions');
const { admin, coordinator, advisors, advisingStudents, normalStudents, STARTING_GROUPS } = require('./data/users');
const { calculateGpa } = require('./utils/calculateGpa');
const { buildScenarios, WALLET_TOP_UPS } = require('./seedScenarios');
const { evaluateConsecutiveProbation } = require('./services/probationWarningService');
const { CURRENT_ACADEMIC_YEAR_START, courseSemester, coursesForSemester, termDetails, buildAcademicHistory } = require('./data/academicHistory');

const isConnectedOrMocked = (fn) =>
  mongoose.connection.readyState === 1 || Boolean(fn && fn._isMockFunction);

async function clearModel(Model) {
  if (isConnectedOrMocked(Model.deleteMany)) {
    await Model.deleteMany({});
  }
}

const PASSWORD = 'Password123!';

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
      walletBalance: WALLET_TOP_UPS[student.studentId] ?? 0,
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
    GraduationPlan.deleteMany({}),
    ExitExamDecision.deleteMany({}),
    StandardScheduleGroup.deleteMany({}),
    Notification.deleteMany({}),
    clearModel(SlotChangeRequest),
    clearModel(WalletTransaction),
    clearModel(ExtraHoursRequest),
    clearModel(FinancialRecord),
    clearModel(FinancialReversalRequest),
    ...SPRINT_TWO_MODELS.map(clearModel),
  ]);

  const createdCourses = await Course.insertMany(courses);

  const createdAdvisors = [];
  const createdStaff = [];
  for (const u of [admin, coordinator, ...advisors]) {
    const doc = await User.create({ ...u, password: PASSWORD });
    createdStaff.push(doc);
    if (u.role === 'Advisor') createdAdvisors.push(doc);
  }
  const coordinatorDoc = createdStaff.find((u) => u.role === 'Coordinator');
  const lailaAdvisor = createdAdvisors.find((a) => a.email === 'laila.mansour@guc.edu.eg') || createdAdvisors[0];

  // The 5 existing advisors are already part of the advising system
  await AdvisingSystemAdvisor.insertMany(
    createdAdvisors.map((a) => ({ advisor: a._id, inAdvisingSystem: true, addedAt: new Date() }))
  );

  const createdStudents = [];
  for (const { advisorIndex, ...s } of advisingStudents) {
    const isOmar = s.email === 'omar.hassan@student.guc.edu.eg' || s.studentId === '64-20001';
    // advisorIndex null leaves the student waiting for the Coordinator to assign an advisor.
    const assignedAdvisor = isOmar ? lailaAdvisor : advisorIndex === null ? null : createdAdvisors[advisorIndex];
    createdStudents.push(await User.create({
      ...s,
      password: PASSWORD,
      advisor: assignedAdvisor?._id || null,
      ...(assignedAdvisor && coordinatorDoc
        ? {
            advisorHistory: [{
              from: null,
              to: assignedAdvisor._id,
              changedBy: coordinatorDoc._id,
              changedAt: new Date(Date.now() - (isOmar ? 6 : 30) * 24 * 60 * 60 * 1000),
            }],
          }
        : {}),
      walletBalance: 0,
    }));
  }
  for (const { advisorIndex, ...s } of normalStudents) {
    createdStudents.push(await User.create({
      ...s,
      password: PASSWORD,
      ...(Number.isInteger(advisorIndex) ? { advisor: createdAdvisors[advisorIndex]._id } : {}),
      walletBalance: 0,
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
    if (student.role === 'Advising Student') {
      const probationEval = evaluateConsecutiveProbation(student, results);
      student.consecutiveProbationSemesters = Math.max(probationEval.consecutiveProbationSemesters, student.email === 'omar.hassan@student.guc.edu.eg' ? 2 : 0);
      student.probationWarningLastSentCycle = null;
      student.probationWarningSentAt = null;
    }
    await student.save();
  }

  // One current term, with a published offering (lecture/tutorial/lab slots) for every
  // course that has a recommended semester.
  const term = await Term.create({
    ...termDetails(CURRENT_ACADEMIC_YEAR_START, 'Winter'),
    teachingStart: new Date('2026-09-20'), teachingEnd: new Date('2027-01-10'),
    advisingDeadline: new Date('2026-12-31'), swapDeadline: new Date('2026-12-31'),
  });
  // Req 24 - the next term starts empty, so the Administrator can copy this term's offerings into it.
  await Term.create(termDetails(CURRENT_ACADEMIC_YEAR_START, 'Spring'));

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
      const [thirdStart, thirdEnd] = TIMES[(n + sessionIndex + 2) % TIMES.length];
      slots.push({
        type, groupNumber: 3, day: DAYS[(n + sessionIndex * 2 + 2) % DAYS.length],
        startTime: thirdStart, endTime: thirdEnd,
        room: `${type === 'Lab' ? 'Lab' : type === 'Lecture' ? 'H' : 'C'}${3 + (n % 7)}.${50 + (n % 20)}`,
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
  // Courses with four contact hours of one type meet twice a week: give every group its second session.
  for (const { offering, slot } of missingSessions([...offeringByCourse.values()], createdCourses)) offering.slots.push(slot);

  // Normal-student cohorts receive published standard templates A, B and C. Each student starts in
  // the group STARTING_GROUPS gives (A otherwise), so every cohort has students to swap with.
  const cohortGroups = new Map();
  const groupOf = (student) => cohortGroups.get(`${student.major}:${student.currentSemester}`)[(STARTING_GROUPS[student.studentId] || 1) - 1];
  for (const student of createdStudents.filter((item) => item.role === 'Normal Student')) {
    const key = `${student.major}:${student.currentSemester}`;
    if (cohortGroups.has(key)) continue;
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
    const groupB = await StandardScheduleGroup.create({
      term: term._id, major: student.major, semester: student.currentSemester,
      groupNumber: 2,
      name: `${student.major} Semester ${student.currentSemester} B`, published: true, courses: coursesForGroup(2),
    });
    const groupC = await StandardScheduleGroup.create({
      term: term._id, major: student.major, semester: student.currentSemester,
      groupNumber: 3,
      name: `${student.major} Semester ${student.currentSemester} C`, published: true, courses: coursesForGroup(3),
    });
    cohortGroups.set(key, [groupA, groupB, groupC]);
  }

  // Register every normal student in the courses of their standard group. Advising students get
  // their current courses only when an advisor processes their schedule (in buildScenarios).
  let registrations = 0;
  for (const student of createdStudents.filter((item) => item.role === 'Normal Student')) {
    const currentCourses = coursesForSemester(student, student.currentSemester, createdCourses);
    for (const course of currentCourses) {
      const offering = offeringByCourse.get(String(course._id));
      if (!offering) continue;
      if (course.majors?.length && !course.majors.includes(student.major)) continue;
      const group = groupOf(student);
      const slotGroup = group.groupNumber;
      await CourseRegistration.create({
        student: student._id, offering: offering._id, term: term._id,
        assignedSlots: offering.slots.filter((slot) => slot.groupNumber === slotGroup).map((slot) => slot._id),
        standardScheduleGroup: group._id,
      });
      offering.slots.filter((slot) => slot.groupNumber === slotGroup).forEach((slot) => { slot.assignedCount += 1; });
      registrations += 1;
    }
  }
  for (const offering of offeringByCourse.values()) await offering.save();
  for (const student of createdStudents.filter((item) => item.role === 'Normal Student')) {
    const group = groupOf(student);
    student.standardScheduleGroup = group._id;
    student.studyGroup = group.name;
    student.scheduleStatus = 'Processed';
    await student.save();
  }

  // Sprint 2 requests, drafts, plans, payments and swaps, made through the app's own API.
  const scenarios = await buildScenarios({ mongoose });
  if (scenarios) console.log(scenarios);

  if (isConnectedOrMocked(LoginActivity.insertMany)) {
    const adminDoc = createdStaff.find((u) => u.role === 'Administrator');
    const lailaDoc = createdAdvisors.find((a) => a.email === 'laila.mansour@guc.edu.eg') || createdAdvisors[0];
    const omarDoc = createdStudents.find((s) => s.email === 'omar.hassan@student.guc.edu.eg') || createdStudents[0];
    const ranaDoc = createdStudents.find((s) => s.email === 'rana.khaled@student.guc.edu.eg');
    const hour = 60 * 60 * 1000;
    const now = Date.now();
    await LoginActivity.insertMany([
      { email: adminDoc.email, user: adminDoc._id, role: adminDoc.role, success: true, reason: 'Login successful', createdAt: new Date(now - 5 * hour), updatedAt: new Date(now - 5 * hour) },
      { email: coordinatorDoc.email, user: coordinatorDoc._id, role: coordinatorDoc.role, success: true, reason: 'Login successful', createdAt: new Date(now - 4 * hour), updatedAt: new Date(now - 4 * hour) },
      { email: lailaDoc.email, user: lailaDoc._id, role: lailaDoc.role, success: false, reason: 'Invalid email or password', createdAt: new Date(now - 3 * hour), updatedAt: new Date(now - 3 * hour) },
      { email: lailaDoc.email, user: lailaDoc._id, role: lailaDoc.role, success: true, reason: 'Login successful', createdAt: new Date(now - 2 * hour), updatedAt: new Date(now - 2 * hour) },
      { email: omarDoc.email, user: omarDoc._id, role: omarDoc.role, success: true, reason: 'Login successful', createdAt: new Date(now - hour), updatedAt: new Date(now - hour) },
      ...(ranaDoc ? [{ email: ranaDoc.email, user: ranaDoc._id, role: ranaDoc.role, success: true, reason: 'Login successful', createdAt: new Date(now - 30 * 60 * 1000), updatedAt: new Date(now - 30 * 60 * 1000) }] : []),
      { email: 'unknown.user@student.guc.edu.eg', user: null, role: null, success: false, reason: 'Invalid email or password', createdAt: new Date(now - 15 * 60 * 1000), updatedAt: new Date(now - 15 * 60 * 1000) },
    ]);
  }
  console.log(`Seeded ${historyTerms.size} history terms and ${historyRegistrations} completed course results (including failures).`);
  console.log(`Seeded 1 current term, 1 empty next term, ${offeringByCourse.size} published offerings, ${registrations} current registrations.`);

  console.log(`Seeded ${courses.length} courses, 1 admin, 1 coordinator, ${advisors.length} advisors,`);
  console.log(`${advisingStudents.length} advising students, ${normalStudents.length} normal students.`);
  console.log(`Password for every account: ${PASSWORD}`);
}

if (require.main === module) {
  if (process.argv.includes('--preview')) previewSeed();
  else seed().catch((err) => {
    console.error(`Seed failed: ${formatDatabaseError(err)}`);
    process.exitCode = 1;
  }).finally(() => mongoose.disconnect());
}

module.exports = { seed, previewSeed };
