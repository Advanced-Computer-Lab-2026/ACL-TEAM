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
  // Added for the sprint 2 test data: every advisor has at least four advising students, and
  // 64-20022 has no advisor yet so the Coordinator can assign one (req 119).
  ['64-20011', 'Yara Mahmoud', 'yara.mahmoud', 'CS', '7th', 'active', { advisorIndex: 0, advisingReason: 'More than two failed courses in a season' }],
  ['64-20012', 'Adham Fathy', 'adham.fathy', 'DMET', '10th', 'active', { advisorIndex: 0 }],
  ['64-20013', 'Malak Samir', 'malak.samir', 'CS', '9th', 'active', { advisorIndex: 1, advisingReason: 'Unattended courses' }],
  ['64-20014', 'Hazem Ali', 'hazem.ali', 'DMET', '9th', 'active', { advisorIndex: 1, advisingReason: 'More than two failed courses in a season' }],
  ['64-20015', 'Lina Ashraf', 'lina.ashraf', 'CS', '10th', 'active',
    { advisorIndex: 2, advisingReason: 'Transfer from another major/university', transferOrigin: 'Computer Engineering, Faculty of Engineering' }],
  ['64-20016', 'Tarek Zaki', 'tarek.zaki', 'DMET', '7th', 'active', { advisorIndex: 2, advisingReason: 'Unattended courses' }],
  ['64-20017', 'Nada Hesham', 'nada.hesham', 'CS', '9th', 'active', { advisorIndex: 3, advisingReason: 'More than two failed courses in a season' }],
  ['64-20018', 'Karma Wagdy', 'karma.wagdy', 'DMET', '9th', 'active',
    { advisorIndex: 3, advisingReason: 'Transfer from another major/university', transferOrigin: 'Applied Arts, Faculty of Arts' }],
  ['64-20019', 'Sherif Kamal', 'sherif.kamal', 'CS', '5th', 'active', { advisorIndex: 3, advisingReason: 'More than two failed courses in a season' }],
  ['64-20020', 'Rania Fikry', 'rania.fikry', 'DMET', '7th', 'active', { advisorIndex: 4, advisingReason: 'Unattended courses' }],
  ['64-20021', 'Bassel Nader', 'bassel.nader', 'CS', '7th', 'active', { advisorIndex: 4 }],
  ['64-20022', 'Mazen Fawzi', 'mazen.fawzi', 'CS', '3rd', 'active', { advisorIndex: null }],
  ['64-20023', 'Habiba Saad', 'habiba.saad', 'CS', '10th', 'active', { advisorIndex: 4 }],
  ['64-20024', 'Salah Mounir', 'salah.mounir', 'CS', '10th', 'active', { advisorIndex: 1 }],
  // A second subject for every action more than one role can take, so each role tests its own student.
  ['64-20025', 'Aya Lotfy', 'aya.lotfy', 'CS', '7th', 'active', { advisorIndex: 0, advisingReason: 'More than two failed courses in a season' }],
  ['64-20026', 'Hossam Adel', 'hossam.adel', 'DMET', '7th', 'active', { advisorIndex: 0, advisingReason: 'More than two failed courses in a season' }],
  ['64-20027', 'Reem Tawfik', 'reem.tawfik', 'CS', '9th', 'active', { advisorIndex: 2, advisingReason: 'More than two failed courses in a season' }],
  ['64-20028', 'Islam Farouk', 'islam.farouk', 'DMET', '9th', 'active', { advisorIndex: 0, advisingReason: 'More than two failed courses in a season' }],
  ['64-20029', 'Sara Mokhtar', 'sara.mokhtar', 'CS', '5th', 'active', { advisorIndex: 4, advisingReason: 'More than two failed courses in a season' }],
  ['64-20030', 'Yehia Badr', 'yehia.badr', 'DMET', '7th', 'active', { advisorIndex: 1, advisingReason: 'Unattended courses' }],
  ['64-20031', 'Nadine Samy', 'nadine.samy', 'CS', '9th', 'active', { advisorIndex: 2, advisingReason: 'More than two failed courses in a season' }],
  ['64-20032', 'Marwan Sabry', 'marwan.sabry', 'CS', '9th', 'active', { advisorIndex: 0, advisingReason: 'More than two failed courses in a season' }],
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
  currentSemester: parseInt(studyGroup, 10), enrollmentStatus,
  advisorIndex: extra.advisorIndex !== undefined ? extra.advisorIndex : i % advisors.length,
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
  // Reqs 35-39 - every normal-student cohort has students in different groups, so a
  // whole-schedule swap opened by one of them can be completed by another.
  ...[
    ['64-30003', 'Laila Hany', 'laila.hany', 'CS', 3],
    ['64-30004', 'Seif Magdy', 'seif.magdy', 'DMET', 5],
    ['64-30005', 'Jana Fouad', 'jana.fouad', 'DMET', 7],
    ['64-30006', 'Mona Adel', 'mona.adel', 'CS', 3],
    ['64-30007', 'Ali Hamdy', 'ali.hamdy', 'DMET', 5],
    ['64-30008', 'Nourhan Ehab', 'nourhan.ehab', 'DMET', 7],
    ['64-30009', 'Amr Gamal', 'amr.gamal', 'CS', 5],
    ['64-30010', 'Dalia Said', 'dalia.said', 'CS', 5],
  ].map(([studentId, fullName, prefix, major, currentSemester]) => simulatedStudent({
    studentId, fullName, email: `${prefix}@student.guc.edu.eg`,
    faculty: 'MET', major, studyGroup: `${currentSemester}th`, currentSemester, enrollmentStatus: 'active',
  })),
];
// The standard schedule group (1 = A, 2 = B, 3 = C) each normal student starts in. Unlisted students start in A.
const STARTING_GROUPS = { '64-30003': 2, '64-30004': 2, '64-30005': 2, '64-30006': 3, '64-30008': 3, '64-30010': 2 };

module.exports = { admin, coordinator, advisors, advisingStudents, normalStudents, STARTING_GROUPS };
