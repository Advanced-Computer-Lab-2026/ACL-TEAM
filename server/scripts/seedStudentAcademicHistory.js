// Adds missing demo results using the same generator as the full seed.
// Existing registrations and their outcomes are preserved.
require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('../src/config/db');
const Course = require('../src/models/Course');
const CourseOffering = require('../src/models/CourseOffering');
const CourseRegistration = require('../src/models/CourseRegistration');
const Term = require('../src/models/Term');
const User = require('../src/models/User');
const ROLES = require('../src/constants/roles');
const catalog = require('../src/data/courses');
const { calculateGpa } = require('../src/utils/calculateGpa');
const { courseSemester, buildAcademicHistory } = require('../src/data/academicHistory');

(async () => {
  try {
    await connectDB();
    for (const course of catalog) {
      await Course.updateOne({ code: course.code }, { $set: course }, { upsert: true });
    }
    const [students, courses] = await Promise.all([
      User.find({ role: { $in: [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT] } })
        .select('_id studentId fullName role major currentSemester').lean(),
      Course.find({ recommendedSemester: { $gte: 1, $lte: 10 } }).lean(),
    ]);
    const termIds = new Map();
    const offeringIds = new Map();
    let termsCreated = 0;
    let offeringsCreated = 0;
    let registrationsCreated = 0;
    for (const student of students) {
      if (!Number.isInteger(student.currentSemester) || student.currentSemester < 1 || student.currentSemester > 10) continue;
      for (const result of buildAcademicHistory(student, courses)) {
        const details = result.term;
        const termKey = `${details.academicYear}:${details.name}`;
        if (!termIds.has(termKey)) {
          const filter = { academicYear: details.academicYear, name: details.name };
          const write = await Term.updateOne(filter, { $setOnInsert: details }, { upsert: true });
          termsCreated += write.upsertedCount || 0;
          termIds.set(termKey, (await Term.findOne(filter).select('_id').lean())._id);
        }
        const termId = termIds.get(termKey);
        const course = result.offering.course;
        const offeringKey = `${termKey}:${course._id}`;
        if (!offeringIds.has(offeringKey)) {
          const filter = { course: course._id, term: termId };
          const write = await CourseOffering.updateOne(filter, { $setOnInsert: {
            ...filter,
            published: false,
            eligibleGroups: (course.majors || []).map((major) => ({ major, semester: courseSemester(course, major) })),
            instructors: ['Historical course offering'],
          } }, { upsert: true });
          offeringsCreated += write.upsertedCount || 0;
          offeringIds.set(offeringKey, (await CourseOffering.findOne(filter).select('_id').lean())._id);
        }
        const filter = { student: student._id, offering: offeringIds.get(offeringKey) };
        const write = await CourseRegistration.updateOne(filter, { $setOnInsert: {
          ...filter, term: termId, academicResult: result.academicResult, grade: result.grade,
        } }, { upsert: true });
        registrationsCreated += write.upsertedCount || 0;
      }
      const registrations = await CourseRegistration.find({ student: student._id })
        .populate({ path: 'offering', populate: { path: 'course', select: 'code creditHours' } })
        .populate('term', 'termStart').lean();
      const { gpa } = calculateGpa(registrations);
      if (gpa != null) await User.findByIdAndUpdate(student._id, { $set: { gpa } });
    }
    console.log(`Academic history backfill complete for ${students.length} students.`);
    console.log(`Created ${termsCreated} terms, ${offeringsCreated} historical offerings, and ${registrationsCreated} course results.`);
  } catch (err) {
    console.error('Could not seed student academic history:', err.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
})();
