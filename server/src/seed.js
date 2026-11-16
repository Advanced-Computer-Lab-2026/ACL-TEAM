// Fills MongoDB with the demo data. Run with: npm run seed
// WARNING: replaces users, courses, terms, offerings and registrations.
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
const { NOTIFICATION_CATEGORIES } = require('./constants/notifications');
const { missingSessions } = require('./utils/missingSessions');
const { admin, coordinator, advisors, advisingStudents, normalStudents, SWAP_PARTNER_IDS } = require('./data/users');
const { calculateGpa } = require('./utils/calculateGpa');
const { buildDemoNotifications } = require('./data/notifications');
const { evaluateConsecutiveProbation } = require('./services/probationWarningService');
const { CURRENT_ACADEMIC_YEAR_START, courseSemester, coursesForSemester, termDetails, buildAcademicHistory } = require('./data/academicHistory');

const isConnectedOrMocked = (fn) =>
  mongoose.connection.readyState === 1 || Boolean(fn && fn._isMockFunction);

async function clearModel(Model) {
  if (isConnectedOrMocked(Model.deleteMany)) {
    await Model.deleteMany({});
  }
}

async function seedDocs(Model, values) {
  if (isConnectedOrMocked(Model.insertMany)) {
    return Model.insertMany(values);
  }
  const docs = [];
  for (const value of values) {
    const doc = new Model(value);
    await doc.validate();
    docs.push(doc);
  }
  return docs;
}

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
  '64-30003': 0, // Laila Hany
  '64-30004': 0, // Seif Magdy
  '64-30005': 0, // Jana Fouad
};

// Req 6 - workflow statuses and blocking steps per student type. Only "Schedule Assigned" is
// set by an action today (assigning a normal student to a standard schedule group); the other
// statuses come from sprint 2 actions, so they are seeded here. Students are given different
// statuses in seed order so every stage of the workflow appears in the demo data.
const ADVISING_WORKFLOW = [
  ['Change Request Pending', 'Advisor must respond to the change request'],
  ['Ready for Student Review', 'Student must review the draft schedule'],
  ['Draft', 'Advisor is preparing the draft schedule'],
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
    GraduationPlan.deleteMany({}),
    ExitExamDecision.deleteMany({}),
    StandardScheduleGroup.deleteMany({}),
    Notification.deleteMany({}),
    clearModel(SlotChangeRequest),
    clearModel(WalletTransaction),
    clearModel(ExtraHoursRequest),
    clearModel(FinancialRecord),
    clearModel(FinancialReversalRequest),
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
    const assignedAdvisor = isOmar ? lailaAdvisor : createdAdvisors[advisorIndex];
    createdStudents.push(await User.create({
      ...s,
      password: PASSWORD,
      advisor: assignedAdvisor._id,
      ...(isOmar && coordinatorDoc
        ? {
            advisorHistory: [{
              from: null,
              to: assignedAdvisor._id,
              changedBy: coordinatorDoc._id,
              changedAt: new Date(Date.now() - 6 * 24 * 60 * 60 * 1000),
            }],
          }
        : {}),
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

  // Normal-student cohorts receive published standard templates (Group A assigned,
  // plus open eligible destination groups B and C for whole-schedule swaps).
  const standardGroups = new Map();
  // Swap partners are seeded into group B so every cohort has two students who can exchange.
  const partnerGroups = new Map();
  const groupOf = (student) => {
    const key = `${student.major}:${student.currentSemester}`;
    return SWAP_PARTNER_IDS.includes(student.studentId) ? partnerGroups.get(key) : standardGroups.get(key);
  };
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
    const groupB = await StandardScheduleGroup.create({
      term: term._id, major: student.major, semester: student.currentSemester,
      groupNumber: 2,
      name: `${student.major} Semester ${student.currentSemester} B`, published: true, courses: coursesForGroup(2),
    });
    await StandardScheduleGroup.create({
      term: term._id, major: student.major, semester: student.currentSemester,
      groupNumber: 3,
      name: `${student.major} Semester ${student.currentSemester} C`, published: true, courses: coursesForGroup(3),
    });
    standardGroups.set(key, groupA);
    partnerGroups.set(key, groupB);
  }

  // Register every student in the courses recommended for their major and semester
  let registrations = 0;
  for (const student of createdStudents) {
    const currentCourses = coursesForSemester(student, student.currentSemester, createdCourses);
    for (const course of currentCourses) {
      const offering = offeringByCourse.get(String(course._id));
      if (!offering) continue;
      if (course.majors?.length && !course.majors.includes(student.major)) continue;
      const group = student.role === 'Normal Student' ? groupOf(student) : null;
      const slotGroup = group?.groupNumber || 1;
      await CourseRegistration.create({
        student: student._id, offering: offering._id, term: term._id,
        assignedSlots: offering.slots.filter((slot) => slot.groupNumber === slotGroup).map((slot) => slot._id),
        standardScheduleGroup: group ? group._id : null,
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

  // Seed a pending SlotChangeRequest for Omar Hassan (assigned to Dr. Laila Mansour)
  const omarStudent = createdStudents.find((s) => s.email === 'omar.hassan@student.guc.edu.eg');
  const omarCurrentCourses = omarStudent ? coursesForSemester(omarStudent, omarStudent.currentSemester, createdCourses) : [];
  const omarTargetCourse = omarCurrentCourses[0];
  const omarTargetOffering = omarTargetCourse ? offeringByCourse.get(String(omarTargetCourse._id)) : null;
  const seededSlotRequests = await seedDocs(
    SlotChangeRequest,
    omarStudent && omarTargetOffering
      ? [{
          student: omarStudent._id,
          advisor: lailaAdvisor._id,
          term: term._id,
          offering: omarTargetOffering._id,
          courseCode: omarTargetCourse.code,
          courseName: omarTargetCourse.name,
          slotType: 'Tutorial',
          fromGroupNumber: 1,
          toGroupNumber: 2,
          reason: 'Requesting Tutorial Group 2 to resolve a back-to-back afternoon schedule conflict.',
          status: 'Pending',
        }]
      : []
  );

  // Seed sample wallet/financial transactions (refund, payment, deferred_charge) for Karim Mostafa
  const DAY_MS = 24 * 60 * 60 * 1000;
  const karimStudent = createdStudents.find((s) => s.email === 'karim.mostafa@student.guc.edu.eg');
  const seededWalletTransactions = await seedDocs(
    WalletTransaction,
    karimStudent
      ? [
          {
            student: karimStudent._id,
            type: 'refund',
            amount: 3000,
            balanceAfter: 3000,
            reference: 'Dropped course credit refund (CSEN 701)',
            createdAt: new Date(Date.now() - 3 * DAY_MS),
            updatedAt: new Date(Date.now() - 3 * DAY_MS),
          },
          {
            student: karimStudent._id,
            type: 'payment',
            amount: 800,
            balanceAfter: 2200,
            reference: 'Extra credit-hour schedule fee payment',
            createdAt: new Date(Date.now() - 2 * DAY_MS),
            updatedAt: new Date(Date.now() - 2 * DAY_MS),
          },
          {
            student: karimStudent._id,
            type: 'deferred_charge',
            amount: 1200,
            balanceAfter: 2200,
            reference: 'Remaining advising charges deferred to next installment',
            createdAt: new Date(Date.now() - DAY_MS),
            updatedAt: new Date(Date.now() - DAY_MS),
          },
        ]
      : []
  );

  // Extra-hours settlement demo (reqs 83-97). Every state the student flow needs is seeded:
  //   Karim  - approved, awaiting payment choice, wallet (2,200 EGP) covers it
  //   Omar   - approved, awaiting payment choice, wallet (0 EGP) cannot cover it -> gateway or installment
  //   Salma  - approved and deferred to the next installment (confirmation + a reversal request)
  //   Youssef- approved and paid through the gateway after one failed attempt (receipt + retry history)
  //   Hana   - still pending, so the Coordinator can approve it and watch the student flow start
  const DAY_AGO = (n) => new Date(Date.now() - n * DAY_MS);
  const HOUR_MS = 60 * 60 * 1000;
  const studentByNumber = (number) => createdStudents.find((s) => s.studentId === number);
  const extraItems = (student, { hours, repeated, skip = 0 }) => {
    const taken = new Set(coursesForSemester(student, student.currentSemester, createdCourses).map((c) => c.code));
    const course = createdCourses.filter((c) => c.recommendedSemester && c.creditHours >= hours && c.type !== 'elective'
      && !taken.has(c.code) && (!c.majors?.length || c.majors.includes(student.major)))[skip];
    return [{ course: course._id, code: course.code, name: course.name, creditHours: hours, repeated }];
  };
  const makeRequest = async (code, student, { hours, repeated = false, skip = 0, decided, settlement, hoursActive = false, extraHistory = [] }) => {
    const submittedAt = DAY_AGO(5);
    const history = [{ action: 'Submitted', by: student.advisor, note: 'Needed to finish the semester on time.', at: submittedAt }];
    if (decided) {
      history.push({ action: 'Approved', by: coordinatorDoc._id, note: 'Eligibility confirmed.', at: DAY_AGO(4) });
      history.push({ action: 'Awaiting Payment Choice', at: DAY_AGO(4), note: 'The student can now pay now or add the amount to the next installment.' });
    }
    return ExtraHoursRequest.create({
      code,
      student: student._id, advisor: student.advisor, term: term._id,
      items: extraItems(student, { hours, repeated, skip }),
      eligibility: { onProbation: false, graduatingWithinYear: true, standardAllowance: 30, currentHours: 30, maxAllowedHours: 34, passed: true, notes: ['Demo data.'] },
      decision: decided
        ? { status: 'Approved', note: 'Eligibility confirmed.', by: coordinatorDoc._id, at: DAY_AGO(4) }
        : { status: 'Pending' },
      settlement: decided ? { option: settlement?.option || null, status: settlement?.status || 'Awaiting Payment Choice' } : { option: null, status: null },
      hoursActive,
      history: [...history, ...extraHistory],
      createdAt: submittedAt,
    });
  };

  const karim = studentByNumber('64-20007');
  const omar = studentByNumber('64-20001');
  const salma = studentByNumber('64-20002');
  const youssef = studentByNumber('64-20003');
  const hana = studentByNumber('64-20009');
  const karimRequest = await makeRequest('EHR-DEMO0001', karim, { hours: 2, decided: true });
  const omarRequest = await makeRequest('EHR-DEMO0002', omar, { hours: 3, repeated: true, decided: true });
  const salmaRequest = await makeRequest('EHR-DEMO0003', salma, {
    hours: 2, decided: true, hoursActive: true,
    settlement: { option: 'Next installment', status: 'Deferred to Next Installment' },
    extraHistory: [{ action: 'Deferred to Next Installment', by: salma._id, note: 'The amount was added to the next university installment.', at: DAY_AGO(3) }],
  });
  const youssefRequest = await makeRequest('EHR-DEMO0004', youssef, {
    hours: 2, decided: true, hoursActive: true,
    settlement: { option: 'Pay now', status: 'Paid' },
    extraHistory: [
      { action: 'Failed', by: youssef._id, note: 'The gateway payment failed. You can try again.', at: DAY_AGO(3) },
      { action: 'Paid', by: youssef._id, note: 'Paid through the payment gateway (TXN-DEMO0002).', at: DAY_AGO(2) },
    ],
  });
  const hanaRequest = await makeRequest('EHR-DEMO0005', hana, { hours: 2 });

  const deferredRecord = await FinancialRecord.create({
    request: salmaRequest._id, requestCode: salmaRequest.code, student: salma._id,
    option: 'Next installment', amount: salmaRequest.totalCost, status: 'Outstanding',
    installment: 'Spring 2026/2027 installment', deferredAt: DAY_AGO(3), reference: 'DEF-DEMO0001',
  });
  await FinancialRecord.create({
    request: youssefRequest._id, requestCode: youssefRequest.code, student: youssef._id,
    option: 'Pay now', method: 'Gateway', amount: youssefRequest.totalCost, status: 'Failed',
    failedAt: DAY_AGO(3), gatewayReference: 'SBX-DEMO0001', reference: 'TXN-DEMO0001',
  });
  await FinancialRecord.create({
    request: youssefRequest._id, requestCode: youssefRequest.code, student: youssef._id,
    option: 'Pay now', method: 'Gateway', amount: youssefRequest.totalCost, status: 'Paid',
    paidAt: DAY_AGO(2), gatewayReference: 'SBX-DEMO0002', reference: 'TXN-DEMO0002',
  });
  const reversalRequest = await FinancialReversalRequest.create({
    record: deferredRecord._id, request: salmaRequest._id, requestCode: salmaRequest.code,
    recordReference: deferredRecord.reference, student: salma._id, kind: 'Cancellation',
    reason: 'I registered for fewer hours than requested.',
  });

  // Coordinator action notifications (one of each kind, with the student and the item they are about)
  const coordinatorNote = (category, entityType, entityId, student, text, ago) => ({
    user: coordinatorDoc._id, message: `${student.fullName} (${student.studentId}) ${text}.`, type: 'warning', category, read: false,
    meta: { entityType, entityId: entityId ? String(entityId) : undefined, studentName: student.fullName, studentId: student.studentId },
    createdAt: new Date(Date.now() - ago), updatedAt: new Date(Date.now() - ago),
  });
  const coordinatorNotes = [
    coordinatorNote(NOTIFICATION_CATEGORIES.COORDINATOR_EXTRA_HOURS, 'extra_hours_request', hanaRequest._id, hana, `has an extra-hours request that needs your decision — ${hanaRequest.code} for ${hanaRequest.requestedHours} hours (${hanaRequest.totalCost} EGP)`, 5 * HOUR_MS),
    coordinatorNote(NOTIFICATION_CATEGORIES.COORDINATOR_FINANCIAL_REVERSAL, 'financial_reversal_request', reversalRequest._id, salma, `has asked for a financial reversal that needs your decision — cancellation of ${deferredRecord.amount} EGP for ${salmaRequest.code} (${deferredRecord.reference})`, 4 * HOUR_MS),
    coordinatorNote(NOTIFICATION_CATEGORIES.COORDINATOR_GRADUATION_PLAN, 'graduation_plan', null, studentByNumber('64-20005'), 'submitted a graduation plan for your review', 3 * HOUR_MS),
    coordinatorNote(NOTIFICATION_CATEGORIES.COORDINATOR_EXIT_EXAM, 'exit_exam_request', null, studentByNumber('64-20010'), 'has an exit-exam request that needs your decision — CSEN 701', 2 * HOUR_MS),
    coordinatorNote(NOTIFICATION_CATEGORIES.COORDINATOR_COURSE_REMOVAL, 'mandatory_course_removal_request', null, studentByNumber('64-20006'), 'has a mandatory-course removal request that needs your decision — MATH 501', HOUR_MS),
  ];

  const demoNotifications = await Notification.insertMany([...buildDemoNotifications({
    admin: createdStaff.find((u) => u.role === 'Administrator'),
    coordinator: createdStaff.find((u) => u.role === 'Coordinator'),
    advisors: createdAdvisors,
    students: createdStudents,
    term,
    courseCount: createdCourses.length,
    offeringCount: offeringByCourse.size,
  }), ...coordinatorNotes]);
  console.log(`Seeded 5 extra-hours requests (awaiting choice, deferred, paid after a failed attempt, pending) and ${coordinatorNotes.length} Coordinator action notifications.`);
  console.log(`Seeded ${demoNotifications.length} demo notifications.`);
  console.log(`Seeded ${seededSlotRequests.length} pending slot-change requests and ${seededWalletTransactions.length} wallet transactions.`);
  console.log(`Seeded ${historyTerms.size} history terms and ${historyRegistrations} completed course results (including failures).`);
  console.log(`Seeded 1 current term, ${offeringByCourse.size} published offerings, ${registrations} current registrations.`);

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
