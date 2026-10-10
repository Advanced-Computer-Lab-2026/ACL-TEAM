const { numericGrade } = require('../constants/grading');

// GUC General Study Regulations, "How to Compute a GPA" and "Types of GPA
// Scores": https://www.guc.edu.eg/docs/content/policiesandregulations/general_study_regulations.pdf
// Sum grade points * credits and divide by the contributing credits. A later
// passing reassessment replaces the previous F for that course in cumulative
// GPA; the original attempt still appears in academic history/transcripts.
function calculateGpa(registrations) {
  const gradedAttempts = [];
  const latestPassByCourse = new Map();
  let totalCredits = 0;
  let weightedGradeTenths = 0;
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

    const courseKey = course._id ? String(course._id) : course.code;
    const termStart = registration.term?.termStart ?? registration.offering?.term?.termStart;
    const attemptTime = termStart == null ? NaN : new Date(termStart).getTime();
    gradedAttempts.push({ registration, course, courseKey, points, attemptTime });
    if (registration.academicResult === 'passed' && courseKey && Number.isFinite(attemptTime)) {
      const previousPass = latestPassByCourse.get(courseKey);
      if (previousPass == null || attemptTime > previousPass) latestPassByCourse.set(courseKey, attemptTime);
    }
  }

  for (const { course, courseKey, points, attemptTime } of gradedAttempts) {
    // Require known academic chronology before replacing an attempt. Input
    // order and document creation dates do not prove when a course was taken.
    if (points === 5 && Number.isFinite(attemptTime)
        && latestPassByCourse.get(courseKey) > attemptTime) continue;

    totalCredits += course.creditHours;
    // Grade points have one decimal place. Using tenths prevents values such
    // as 0.7 from accumulating floating-point noise before the final rounding.
    weightedGradeTenths += Math.round(points * 10) * course.creditHours;
    gradedCourses += 1;
  }

  // GUC uses sum(grade points * course credits) / sum(course credits).
  // Round only the final weighted average to the one decimal place used by
  // this app; the stored value also determines the 3.5 advising threshold.
  return {
    gpa: totalCredits ? Math.round(weightedGradeTenths / totalCredits) / 10 : null,
    totalCredits,
    gradedCourses,
  };
}

module.exports = { calculateGpa };
