const { numericGrade } = require('../constants/grading');

// Use the same recorded outcomes as academic history and transcripts. Each
// graded attempt contributes its credits; removal approval does not erase it.
function calculateGpa(registrations) {
  let totalCredits = 0;
  let weightedPoints = 0;
  let gradedCourses = 0;

  for (const registration of registrations) {
    if (!['passed', 'failed', 'unattended'].includes(registration.academicResult)) continue;
    if (registration.grade == null || String(registration.grade).trim() === '') continue;

    const points = numericGrade(registration.grade);
    const course = registration.offering?.course;
    if (points == null) throw new Error('A recorded grade is not on the German grading scale');
    if (!course || !Number.isFinite(course.creditHours) || course.creditHours <= 0) {
      throw new Error('A graded registration needs a linked course with positive credit hours');
    }
    if ((registration.academicResult === 'passed') !== (points < 5)) {
      throw new Error(`Grade and academic result disagree for ${course.code || 'a course'}`);
    }

    totalCredits += course.creditHours;
    weightedPoints += points * course.creditHours;
    gradedCourses += 1;
  }

  // Retain precision around the 3.5 role boundary, removing only floating-point noise.
  return {
    gpa: totalCredits ? Number((weightedPoints / totalCredits).toFixed(10)) : null,
    totalCredits,
    gradedCourses,
  };
}

module.exports = { calculateGpa };
