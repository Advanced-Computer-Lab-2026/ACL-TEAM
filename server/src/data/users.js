const ROLES = require('../constants/roles');

const staff = (fullName, email, role) => ({ fullName, email, role, faculty: 'MET' });

const admin = staff('Admin User', 'admin@guc.edu.eg', ROLES.ADMINISTRATOR);
const coordinator = staff('Coordinator User', 'coordinator@guc.e  du.eg', ROLES.COORDINATOR);

const advisors = [
  staff('Dr. Laila Mansour', 'laila.mansour@guc.edu.eg', ROLES.ADVISOR),
  staff('Dr. Khaled Nasr', 'khaled.nasr@guc.edu.eg', ROLES.ADVISOR),
  staff('Dr. Heba Fawzy', 'heba.fawzy@guc.edu.eg', ROLES.ADVISOR),
  staff('Dr. Tamer Sobhy', 'tamer.sobhy@guc.edu.eg', ROLES.ADVISOR),
  staff('Dr. Dina Ragab', 'dina.ragab@guc.edu.eg', ROLES.ADVISOR),
];

const P = 'Probation';
const G = 'Good Academic Standing';
// [studentId, name, email prefix, gpa (4.0 scale, assumption), major, standing, study group, status]
const rows = [
  ['64-20001', 'Omar Hassan', 'omar.hassan', 1.6, 'CS', P, '5th', 'active'],
  ['64-20002', 'Salma Adel', 'salma.adel', 3.4, 'CS', G, '7th', 'active'],
  ['64-20003', 'Youssef Nabil', 'youssef.nabil', 2.9, 'DMET', G, '6th', 'active'],
  ['64-20004', 'Mariam Sherif', 'mariam.sherif', 1.8, 'DMET', P, '7th', 'active'],
  ['64-20005', 'Ahmed Tarek', 'ahmed.tarek', 3.1, 'CS', G, '9th', 'active'],
  ['64-20006', 'Nour Ibrahim', 'nour.ibrahim', 2.5, 'DMET', G, '9th', 'active'],
  ['64-20007', 'Karim Mostafa', 'karim.mostafa', 3.7, 'CS', G, '10th', 'active'],
  ['64-20008', 'Farah Emad', 'farah.emad', 1.9, 'DMET', P, '4th', 'inactive'],
  ['64-20009', 'Hana Wael', 'hana.wael', 2.8, 'CS', G, '3rd', 'active'],
  ['64-20010', 'Mostafa Saeed', 'mostafa.saeed', 3.0, 'DMET', G, '10th', 'active'],
];

// advisorIndex spreads the students over the 5 advisors (2 each)
const advisingStudents = rows.map(([studentId, fullName, prefix, gpa, major, academicStanding, studyGroup, enrollmentStatus], i) => ({
  studentId, fullName, email: `${prefix}@student.guc.edu.eg`, role: ROLES.ADVISING_STUDENT,
  faculty: 'MET', major, gpa, academicStanding, studyGroup,
  currentSemester: parseInt(studyGroup, 10), enrollmentStatus, advisorIndex: i % advisors.length,
}));

// Extra, optional: normal students for testing (not required by the evaluation sheet)
const normalStudents = [
  { studentId: '64-30001', fullName: 'Rana Khaled', email: 'rana.khaled@student.guc.edu.eg', role: ROLES.NORMAL_STUDENT,
    faculty: 'MET', major: 'CS', gpa: 3.2, academicStanding: G, studyGroup: '3rd', currentSemester: 3, enrollmentStatus: 'active' },
  { studentId: '64-30002', fullName: 'Ziad Amr', email: 'ziad.amr@student.guc.edu.eg', role: ROLES.NORMAL_STUDENT,
    faculty: 'MET', major: 'DMET', gpa: 2.7, academicStanding: G, studyGroup: '5th', currentSemester: 5, enrollmentStatus: 'active' },
];

module.exports = { admin, coordinator, advisors, advisingStudents, normalStudents };
