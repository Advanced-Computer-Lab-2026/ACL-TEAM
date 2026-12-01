// Reproducible demo results: profiles describe performance, never a fixed GPA.
// GPA is calculated from these grades and the catalogue's course hours.
const CURRENT_ACADEMIC_YEAR_START = 2026;
const DAY = 24 * 60 * 60 * 1000;

const PROFILES = {
  '64-20001': { grades: ['C', 'C-', 'D+', 'D', 'D+', 'D', 'D+'], failures: ['EDPT 201'], retake: 'CHEMp 102' },
  // 64-20002, 64-20005 and 64-20006 are advising for a reason other than probation (GPA below 3.7).
  '64-20002': { grades: ['B', 'C+', 'C', 'C-', 'C', 'C+'], failures: ['PHYSp 301'], unattended: true, retake: 'EDPT 201' },
  '64-20003': { grades: ['C', 'D+', 'D', 'D', 'D', 'D', 'D+'], failures: ['MATH 501'], retake: 'EDPT 201' },
  '64-20004': { grades: ['B-', 'C', 'C-', 'D+', 'D', 'D', 'D', 'D', 'D', 'D'], failures: ['PHYSp 301'], unattended: true, retake: 'EDPT 201' },
  '64-20005': { grades: ['B', 'C+', 'C', 'C-', 'C', 'C+'], failures: ['CSEN 701', 'MATH 501'], retake: 'PHYSp 301' },
  '64-20006': { grades: ['B', 'C+', 'C', 'C-', 'C', 'C+'], failures: ['MATH 501'], retake: 'EDPT 201' },
  '64-20007': { grades: ['C-', 'D', 'D', 'D', 'D', 'D', 'D'], failures: ['CSEN 701', 'EDPT 201'], retake: 'PHYSp 301' },
  '64-20008': { grades: ['C', 'C-', 'D+', 'D', 'D', 'D', 'D'], failures: ['EDPT 201'], retake: 'CHEMp 102' },
  '64-20009': { grades: ['C-', 'D+', 'D', 'D+', 'D', 'D', 'D'], failures: ['EDPT 201'], retake: 'CHEMp 102' },
  '64-20010': { grades: ['C', 'D', 'D', 'D', 'D', 'D', 'D', 'D'], failures: ['CSEN 701', 'MATH 501'], retake: 'PHYSp 301' },
  // Sprint 2 test students. 64-20012, 64-20021, 64-20022 and 64-20023 are on probation; the rest
  // are advising for another reason. Each has one failed course, so the seventh-semester and later
  // students are eligible for the bachelor project and the tenth-semester ones can request an exit exam.
  '64-20011': { grades: ['B', 'C+', 'C', 'C-', 'C', 'C+'], failures: ['MATH 501'] },
  '64-20012': { grades: ['C-', 'D', 'D', 'D', 'D', 'D', 'D'], failures: ['CSEN 701'] },
  '64-20013': { grades: ['B', 'C+', 'C', 'C-', 'C', 'C+'], failures: ['CSEN 701'], unattended: true },
  '64-20014': { grades: ['B', 'C+', 'C', 'C-', 'C', 'C+'], failures: ['MATH 501'] },
  '64-20015': { grades: ['B', 'C+', 'C', 'C-', 'C', 'C+'], failures: ['CSEN 701'] },
  '64-20016': { grades: ['B', 'C+', 'C', 'C-', 'C', 'C+'], failures: ['MATH 501'] },
  '64-20017': { grades: ['B', 'C+', 'C', 'C-', 'C', 'C+'], failures: ['CSEN 701'] },
  '64-20018': { grades: ['B', 'C+', 'C', 'C-', 'C', 'C+'], failures: ['MATH 501'] },
  '64-20019': { grades: ['B', 'C+', 'C', 'C-', 'C', 'C+'], failures: ['EDPT 201'] },
  '64-20020': { grades: ['B', 'C+', 'C', 'C-', 'C', 'C+'], failures: ['MATH 501'] },
  '64-20021': { grades: ['C-', 'D+', 'D', 'D+', 'D', 'D', 'D'], failures: ['MATH 501'] },
  '64-20022': { grades: ['C-', 'D+', 'D', 'D+', 'D', 'D', 'D'], failures: ['EDPT 201'] },
  '64-20023': { grades: ['C-', 'D', 'D', 'D', 'D', 'D', 'D'], failures: ['CSEN 701'] },
  '64-20024': { grades: ['C-', 'D', 'D+', 'D', 'D', 'D', 'D'], failures: ['CSEN 701'] },
  '64-20025': { grades: ['B', 'C+', 'C', 'C-', 'C', 'C+'], failures: ['MATH 501'] },
  '64-20026': { grades: ['B', 'C+', 'C', 'C-', 'C', 'C+'], failures: ['MATH 501'] },
  '64-20027': { grades: ['B', 'C+', 'C', 'C-', 'C', 'C+'], failures: ['MATH 501'] },
  '64-20028': { grades: ['B', 'C+', 'C', 'C-', 'C', 'C+'], failures: ['MATH 501'] },
  '64-20029': { grades: ['B', 'C+', 'C', 'C-', 'C', 'C+'], failures: ['EDPT 201'] },
  '64-20030': { grades: ['B', 'C+', 'C', 'C-', 'C', 'C+'], failures: ['MATH 501'] },
  '64-20031': { grades: ['B', 'C+', 'C', 'C-', 'C', 'C+'], failures: ['MATH 501'] },
  '64-20032': { grades: ['B', 'C+', 'C', 'C-', 'C', 'C+'], failures: ['MATH 501'] },
  '64-30001': { grades: ['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+'], failures: [] },
  '64-30002': { grades: ['B+', 'B', 'B-', 'C+', 'C', 'C-', 'C+'], failures: [], retake: 'EDPT 201' },
};

const courseSemester = (course, major) =>
  Number(course.recommendedSemesterByMajor?.[major] ?? course.recommendedSemester);

function selectedElectives(student, semester, electiveCourses) {
  if ((semester !== 9 && semester !== 10) || electiveCourses.length < 2) return [];
  const studentNumber = Number(String(student.studentId || '').replace(/\D/g, '')) || 0;
  const first = (studentNumber * 2 + (semester === 10 ? 2 : 0)) % electiveCourses.length;
  return [electiveCourses[first], electiveCourses[(first + 1) % electiveCourses.length]];
}

function coursesForSemester(student, semester, courses) {
  return [
    ...courses.filter((course) => course.type !== 'elective'
      && courseSemester(course, student.major) === semester
      && (!course.majors?.length || course.majors.includes(student.major))),
    ...selectedElectives(student, semester, courses.filter((course) => course.type === 'elective')),
  ];
}

function termDetails(yearStart, name) {
  const year = yearStart + (name === 'Winter' ? 0 : 1);
  const termStart = new Date(Date.UTC(year, name === 'Winter' ? 8 : name === 'Spring' ? 1 : 6, 1));
  const termEnd = new Date(Date.UTC(year + (name === 'Winter' ? 1 : 0), name === 'Winter' ? 0 : name === 'Spring' ? 5 : 7, name === 'Spring' ? 30 : 31));
  return {
    academicYear: `${yearStart}/${yearStart + 1}`,
    name,
    termStart,
    termEnd,
    teachingStart: new Date(termStart.getTime() + 14 * DAY),
    teachingEnd: new Date(termEnd.getTime() - 14 * DAY),
    advisingDeadline: termEnd,
    swapDeadline: termEnd,
  };
}

function historicalTerm(student, semester, currentYearStart = CURRENT_ACADEMIC_YEAR_START) {
  const entryYear = currentYearStart - Math.floor((student.currentSemester - 1) / 2);
  const yearStart = entryYear + Math.floor((semester - 1) / 2);
  // All demo students are active in Winter. Even-semester cohorts completed
  // their preceding semester in Summer (an accelerated/off-cycle demo cohort).
  if (yearStart === currentYearStart) return termDetails(currentYearStart - 1, 'Summer');
  return termDetails(yearStart, semester % 2 ? 'Winter' : 'Spring');
}

function stableHash(value) {
  return [...value].reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) >>> 0, 0);
}

function buildAcademicHistory(student, courses, currentYearStart = CURRENT_ACADEMIC_YEAR_START) {
  if (!Number.isInteger(student.currentSemester) || student.currentSemester < 1 || student.currentSemester > 10) {
    throw new RangeError('A demo student needs a current semester from 1 to 10');
  }
  const profile = PROFILES[student.studentId] || (student.role === 'Advising Student'
    ? { grades: ['C-', 'D+', 'D', 'D'], failures: ['EDPT 201'] }
    : { grades: ['A-', 'B+', 'B', 'B-', 'C+'], failures: [] });
  const results = [];
  const passedCodes = new Set();
  for (let semester = 1; semester < student.currentSemester; semester += 1) {
    const term = historicalTerm(student, semester, currentYearStart);
    for (const course of coursesForSemester(student, semester, courses)) {
      if ((course.prerequisites || []).some((code) => !passedCodes.has(code))) {
        throw new Error(`Missing passed prerequisite before ${course.code} for ${student.studentId}`);
      }
      const retake = course.code === profile.retake && semester + 1 < student.currentSemester;
      const failed = profile.failures.includes(course.code) || retake;
      const grade = failed ? 'F' : profile.grades[stableHash(`${student.studentId}:${course.code}:${semester}`) % profile.grades.length];
      results.push({
        offering: { course }, term,
        academicResult: failed ? (profile.unattended && !retake ? 'unattended' : 'failed') : 'passed',
        grade,
      });
      if (!failed) passedCodes.add(course.code);
      if (retake) {
        results.push({
          offering: { course },
          term: historicalTerm(student, semester + 1, currentYearStart),
          academicResult: 'passed',
          grade: profile.grades[stableHash(`${student.studentId}:${course.code}:retake`) % profile.grades.length],
        });
        // Every simulated retake course has no downstream prerequisites.
        passedCodes.add(course.code);
      }
    }
  }
  return results.sort((a, b) => a.term.termStart - b.term.termStart || a.offering.course.code.localeCompare(b.offering.course.code));
}

module.exports = {
  CURRENT_ACADEMIC_YEAR_START,
  courseSemester,
  selectedElectives,
  coursesForSemester,
  termDetails,
  historicalTerm,
  buildAcademicHistory,
};
