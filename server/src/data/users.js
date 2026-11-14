const ROLES = require('../constants/roles');
const { classifyGpa } = require('../constants/grading');
const { calculateGpa } = require('../utils/calculateGpa');
const { buildAcademicHistory } = require('./academicHistory');
const courses = require('./courses');

const staff = (fullName, email, role) => ({ fullName, email, role, faculty: 'MET' });

const admin = staff('Admin User', 'admin@guc.edu.eg', ROLES.ADMINISTRATOR);
const coordinator = staff('Coordinator User', 'coordinator@guc.edu.eg', ROLES.COORDINATOR);

const advisors = [
  staff('Dr. Laila Mansour', 'laila.mansour@guc.edu.eg', ROLES.ADVISOR),
  staff('Dr. Khaled Nasr', 'khaled.nasr@guc.edu.eg', ROLES.ADVISOR),
  staff('Dr. Heba Fawzy', 'heba.fawzy@guc.edu.eg', ROLES.ADVISOR),
  staff('Dr. Tamer Sobhy', 'tamer.sobhy@guc.edu.eg', ROLES.ADVISOR),
  staff('Dr. Dina Ragab', 'dina.ragab@guc.edu.eg', ROLES.ADVISOR),
];

// The ten evaluation-cohort students are simulated advising students. The seed
// uses the same grade generator to calculate and persist their GPA.
// Role and academic standing are derived from GPA and, below 3.7, a non-probation advising reason.
const rows = [
  ['64-20001', 'Omar Hassan', 'omar.hassan', 'CS', '5th', 'active'],
  ['64-20002', 'Salma Adel', 'salma.adel', 'CS', '7th', 'active', { advisingReason: 'Unattended courses' }],
  ['64-20003', 'Youssef Nabil', 'youssef.nabil', 'DMET', '6th', 'active'],
  ['64-20004', 'Mariam Sherif', 'mariam.sherif', 'DMET', '7th', 'active'],
  ['64-20005', 'Ahmed Tarek', 'ahmed.tarek', 'CS', '9th', 'active',
    { advisingReason: 'Transfer from another major/university', transferOrigin: 'Mechatronics, Faculty of Engineering' }],
  ['64-20006', 'Nour Ibrahim', 'nour.ibrahim', 'DMET', '9th', 'active', { advisingReason: 'More than two failed courses in a season' }],
  ['64-20007', 'Karim Mostafa', 'karim.mostafa', 'CS', '10th', 'active'],
  ['64-20008', 'Farah Emad', 'farah.emad', 'DMET', '4th', 'inactive'],
  ['64-20009', 'Hana Wael', 'hana.wael', 'CS', '3rd', 'active'],
  ['64-20010', 'Mostafa Saeed', 'mostafa.saeed', 'DMET', '10th', 'active'],
];

// advisorIndex preserves the supplied advisor assignment for each cohort student.
function simulatedStudent(student) {
  const gpa = calculateGpa(buildAcademicHistory(student, courses)).gpa;
  return { ...student, gpa, ...classifyGpa(gpa, student.advisingReason) };
}
const students = rows.map(([studentId, fullName, prefix, major, studyGroup, enrollmentStatus, extra = {}], i) => simulatedStudent({
  ...extra,
  studentId, fullName, email: `${prefix}@student.guc.edu.eg`,
  faculty: 'MET', major, studyGroup,
  currentSemester: parseInt(studyGroup, 10), enrollmentStatus, advisorIndex: i % advisors.length,
}));
const advisingStudents = students.filter((student) => student.role === ROLES.ADVISING_STUDENT);

// Extra, optional: normal students for testing (not required by the evaluation sheet)
const normalStudents = [
  ...students.filter((student) => student.role === ROLES.NORMAL_STUDENT)
    .map((student) => student),
  simulatedStudent({ studentId: '64-30001', fullName: 'Rana Khaled', email: 'rana.khaled@student.guc.edu.eg',
    faculty: 'MET', major: 'CS', studyGroup: '3rd', currentSemester: 3, enrollmentStatus: 'active' }),
  simulatedStudent({ studentId: '64-30002', fullName: 'Ziad Amr', email: 'ziad.amr@student.guc.edu.eg',
    faculty: 'MET', major: 'DMET', studyGroup: '5th', currentSemester: 5, enrollmentStatus: 'active' }),
  // Reqs 36, 37 - one partner per normal-student cohort. The seed places them in group B,
  // so a whole-schedule swap opened by either student of a cohort can be completed by the other.
  ...[
    ['64-30003', 'Laila Hany', 'laila.hany', 'CS', 3],
    ['64-30004', 'Seif Magdy', 'seif.magdy', 'DMET', 5],
    ['64-30005', 'Jana Fouad', 'jana.fouad', 'DMET', 7],
  ].map(([studentId, fullName, prefix, major, currentSemester]) => simulatedStudent({
    studentId, fullName, email: `${prefix}@student.guc.edu.eg`,
    faculty: 'MET', major, studyGroup: `${currentSemester}th`, currentSemester, enrollmentStatus: 'active',
  })),
];
// Seeded into group B instead of group A.
const SWAP_PARTNER_IDS = ['64-30003', '64-30004', '64-30005'];

module.exports = { admin, coordinator, advisors, advisingStudents, normalStudents, SWAP_PARTNER_IDS };
