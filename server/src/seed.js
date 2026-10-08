// Fills MongoDB with the data the evaluation requires. Run with: npm run seed
// WARNING: wipes the users, courses and advising-system membership collections first.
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
const { admin, coordinator, advisors, advisingStudents, normalStudents } = require('./data/users');

const PASSWORD = 'Password123!';

(async () => {
  await connectDB();
  await Promise.all([
    User.deleteMany({}),
    Course.deleteMany({}),
    AdvisingSystemAdvisor.deleteMany({}),
    Term.deleteMany({}),
    CourseOffering.deleteMany({}),
    CourseRegistration.deleteMany({}),
    StandardScheduleGroup.deleteMany({}),
  ]);

  const createdCourses = await Course.insertMany(courses);

  const createdAdvisors = [];
  for (const u of [admin, coordinator, ...advisors]) {
    const doc = await User.create({ ...u, password: PASSWORD });
    if (u.role === 'Advisor') createdAdvisors.push(doc);
  }

  // The 5 existing advisors are already part of the advising system
  await AdvisingSystemAdvisor.insertMany(
    createdAdvisors.map((a) => ({ advisor: a._id, inAdvisingSystem: true, addedAt: new Date() }))
  );

  const createdStudents = [];
  for (const { advisorIndex, ...s } of advisingStudents) {
    createdStudents.push(await User.create({ ...s, password: PASSWORD, advisor: createdAdvisors[advisorIndex]._id }));
  }
  for (const s of normalStudents) createdStudents.push(await User.create({ ...s, password: PASSWORD }));

  // One current term, with a published offering (lecture/tutorial/lab slots) for every
  // course that has a recommended semester.
  const term = await Term.create({
    academicYear: '2026/2027', name: 'Winter',
    termStart: new Date('2026-09-01'), termEnd: new Date('2027-01-31'),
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
      eligibleGroups: (course.majors || []).map((major) => ({ major, semester: course.recommendedSemester })),
    }));
  }

  // The two normal-student cohorts receive published standard templates.  A
  // coordinator can later reassign either student through the assignment API.
  const standardGroups = new Map();
  for (const student of createdStudents.filter((item) => item.role === 'Normal Student')) {
    const key = `${student.major}:${student.currentSemester}`;
    if (standardGroups.has(key)) continue;
    const coursesForGroup = (groupNumber) => [...offeringByCourse.values()]
      .filter((offering) => offering.eligibleGroups.some((eligible) =>
        eligible.major === student.major && eligible.semester === student.currentSemester))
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
    for (const course of createdCourses) {
      const offering = offeringByCourse.get(String(course._id));
      if (!offering || course.recommendedSemester !== student.currentSemester) continue;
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
  console.log(`Seeded 1 term, ${offeringByCourse.size} published offerings, ${registrations} registrations.`);

  console.log(`Seeded ${courses.length} courses, 1 admin, 1 coordinator, ${advisors.length} advisors,`);
  console.log(`${advisingStudents.length} advising students, ${normalStudents.length} normal students.`);
  console.log(`Password for every account: ${PASSWORD}`);
  await mongoose.disconnect();
})();
