// Fills MongoDB with the data the evaluation requires. Run with: npm run seed
// WARNING: wipes the users, courses and advising-system membership collections first.
require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('./config/db');
const User = require('./models/User');
const Course = require('./models/Course');
const AdvisingSystemAdvisor = require('./models/AdvisingSystemAdvisor');
const courses = require('./data/courses');
const { admin, coordinator, advisors, advisingStudents, normalStudents } = require('./data/users');

const PASSWORD = 'Password123!';

(async () => {
  await connectDB();
  await Promise.all([
    User.deleteMany({}),
    Course.deleteMany({}),
    AdvisingSystemAdvisor.deleteMany({}),
  ]);

  await Course.insertMany(courses);

  const createdAdvisors = [];
  for (const u of [admin, coordinator, ...advisors]) {
    const doc = await User.create({ ...u, password: PASSWORD });
    if (u.role === 'Advisor') createdAdvisors.push(doc);
  }

  // The 5 existing advisors are already part of the advising system
  await AdvisingSystemAdvisor.insertMany(
    createdAdvisors.map((a) => ({ advisor: a._id, inAdvisingSystem: true, addedAt: new Date() }))
  );

  for (const { advisorIndex, ...s } of advisingStudents) {
    await User.create({ ...s, password: PASSWORD, advisor: createdAdvisors[advisorIndex]._id });
  }
  for (const s of normalStudents) await User.create({ ...s, password: PASSWORD });

  console.log(`Seeded ${courses.length} courses, 1 admin, 1 coordinator, ${advisors.length} advisors,`);
  console.log(`${advisingStudents.length} advising students, ${normalStudents.length} normal students.`);
  console.log(`Password for every account: ${PASSWORD}`);
  await mongoose.disconnect();
})();