// Source: MET / DMET curriculum sheet. Hours: 2 hours = 1 lecture / tutorial / lab.
const CS = ['CS'];
const DM = ['DMET'];
const ALL = ['CS', 'DMET'];

// Odd semesters -> Winter, even -> Spring (assumption; edit if your sheet says otherwise)
const seasonOf = (sem) => (sem ? (sem % 2 ? ['Winter'] : ['Spring']) : ['Winter', 'Spring', 'Summer']);

const c = (code, name, l, t, lab, sem, majors, prereqs = [], type = 'core') => ({
  code, name,
  lectureHours: l, tutorialHours: t, labHours: lab,
  totalHours: l + t + lab,
  creditHours: l + t + lab, // ASSUMPTION: credit hours = total contact hours
  type, faculty: 'MET', majors,
  recommendedSemester: typeof sem === 'number' ? sem : Math.min(...Object.values(sem)),
  recommendedSemesterByMajor: typeof sem === 'number' ? undefined : sem,
  offeringSeason: typeof sem === 'number'
    ? seasonOf(sem)
    : [...new Set(Object.values(sem).flatMap(seasonOf))],
  prerequisites: prereqs,
});

const core = [
  // 1st semester
  c('CSEN 102', 'Introduction to Computer Science', 2, 2, 2, 1, ALL),
  c('MATH 103', 'Maths', 4, 4, 0, 1, ALL),
  c('CHEMp 102', 'Chemistry', 0, 0, 2, 1, ALL),
  c('CHEMt 102', 'Chemistry', 2, 2, 0, 1, ALL),
  c('PHYS 101', 'Physics', 3, 2, 0, 1, ALL),
  c('EDPT 201', 'Production Technology', 1, 2, 0, 1, ALL),
  // 2nd semester
  c('MATH 203', 'Mathematics I', 4, 4, 0, 2, ALL, ['MATH 103']),
  c('PHYS 202', 'Physics II', 3, 2, 0, 2, ALL, ['PHYS 101']),
  c('CSEN 202', 'Introduction to Computer Programming', 2, 2, 2, 2, ALL, ['CSEN 102']),
  c('ENGD 301', 'Engineering Drawing & Design', 1, 2, 0, 2, ALL),
  c('ELCT 201', 'Digital Logic Design', 2, 2, 0, 2, ALL),
  // 3rd semester
  c('MATH 301', 'Mathematics III', 4, 4, 0, 3, ALL, ['MATH 103', 'MATH 203']),
  c('PHYSp 301', 'Physics III (p)', 0, 0, 2, 3, ALL),
  c('PHYSt 301', 'Physics III (t)', 3, 2, 0, 3, ALL, ['PHYS 101', 'PHYS 202']),
  c('ELCT 301', 'Electric Circuits I', 2, 2, 2, 3, ALL),
  c('CSEN 301', 'Data Structures and Algorithms', 2, 2, 2, 3, ALL, ['CSEN 102', 'CSEN 202']),
  // 4th semester
  c('MATH 401', 'Mathematics IV Probability and Statistics', 2, 2, 0, 4, ALL, ['MATH 103', 'MATH 203', 'MATH 301']),
  c('CSEN 403', 'Concepts of Programming Languages', 2, 2, 0, 4, ALL, ['CSEN 202']),
  c('CSIS 402', 'Computer Organization and System Programming', 2, 2, 0, 4, ALL, ['ELCT 201']),
  c('CSEN 401', 'Computer Programming Lab', 2, 0, 2, 4, ALL, ['CSEN 202', 'CSEN 301']),
  c('ELCT 401', 'Electric Circuits II', 2, 2, 2, 4, ALL, ['ELCT 301']),
  c('COMM 401', 'Signal and System Theory', 2, 2, 2, 4, ALL, ['MATH 103']),
  // 5th semester
  c('MATH 501', 'Mathematics V (Discrete Math)', 2, 2, 0, 5, ALL),
  c('DMET 501', 'Introduction to Media Engineering', 2, 2, 0, 5, ALL, ['CSEN 202']),
  c('CSEN 501', 'Data Base I', 2, 2, 2, 5, ALL),
  c('CSEN 503', 'Introduction to Communication Networks', 2, 2, 0, 5, ALL, ['CSEN 301']),
  c('CSEN 605', 'Digital System Design', 2, 2, 0, 5, ALL),
  c('CSEN 502', 'Theory of Computation', 4, 2, 0, 5, CS, ['CSEN 202']),
  // DMET 502 is semester 5 for DMET and semester 7 for CS.
  c('DMET 502', 'Computer Graphics', 2, 2, 2, { CS: 7, DMET: 5 }, ALL, ['CSEN 202', 'CSEN 301']),
  // 6th semester
  c('CSEN 601', 'Computer System Architecture', 2, 2, 2, 6, ALL, ['ELCT 201', 'CSIS 402']),
  c('CSEN 602', 'Operating Systems', 2, 2, 0, 6, ALL, ['CSEN 301']),
  c('MNGT 601', 'Introduction to Management', 2, 0, 0, 6, ALL),
  c('DMET 602', 'Network and Media lab', 2, 0, 2, 6, ALL, ['CSEN 503']),
  c('CSEN 603', 'Software Engineering', 2, 0, 2, 6, CS),
  c('CSEN 604', 'Data Bases II', 2, 0, 2, 6, CS, ['CSEN 501']),
  c('DMET 601', 'Web Technologies and Usability', 2, 0, 2, 6, DM, ['CSEN 202']),
  c('DMET 603', 'Digital Signal Processing', 2, 2, 0, 6, DM, ['COMM 401']),
  // 7th semester
  c('CSEN 701', 'Embedded System Architecture', 3, 2, 0, 7, ALL),
  c('CSEN 703', 'Analysis and Design of Algorithms', 2, 2, 0, 7, CS),
  c('CSEN 702', 'Microprocessors', 3, 2, 0, 7, CS, ['CSEN 601']),
  c('CSEN 704', 'Advanced Computer Lab', 0, 0, 4, 7, CS),
  c('DMET 702', 'Visualization and Animation', 3, 2, 2, 7, DM, ['CSEN 202', 'CSEN 301', 'DMET 502']),
  c('DMET 703', 'Video and Audio Technology', 2, 2, 0, 7, DM, ['DMET 603']),
  c('DMET 704', 'Multimedia & Networking', 2, 2, 0, 7, DM, ['CSEN 503']),
  c('DMET 706', 'Advanced Media Lab', 0, 0, 4, 7, DM),
  // The sheet reserves semester 8 for bachelor projects but supplies no code.
  // BACH 800 is a demo code. The 15-credit thesis weight follows the MET
  // accreditation report (2018), p. 19; it has no weekly classroom sessions.
  // https://backend.deqar.eu/reports/ACQUIN/20210810_1253-Kairo_GUC_Accreditation_Report_IET_MET_BSc_MSc.pdf
  { ...c('BACH 800', 'Bachelor Project', 0, 0, 0, 8, ALL), creditHours: 15 },
  // 9th semester
  c('DMET 901', 'Computer Vision', 2, 2, 0, 9, ALL, ['DMET 502']),
  c('CSEN 901', 'Artificial Intelligence', 2, 2, 0, 9, CS, ['CSEN 301']),
  c('CSEN 903', 'Advanced Computer Lab', 0, 0, 4, 9, CS),
  c('DMET 902', 'Advanced Video Processing', 2, 2, 0, 9, DM, ['DMET 603', 'DMET 703']),
  c('DMET 904', 'Advanced Media Lab', 0, 0, 4, 9, DM),
  // 10th semester
  c('HUMA 1001', 'Project Management', 2, 2, 0, 10, ALL, [], 'huma'),
  c('SEMN 1001', 'Seminar', 2, 0, 0, 10, ALL), // placeholder code: sheet says "xxxx"
  c('CSEN 1001', 'Computer and Network Security', 2, 2, 0, 10, CS),
  c('CSEN 1002', 'Advanced Computer Lab', 0, 0, 4, 10, CS),
  c('CSEN 1003', 'Compiler', 2, 2, 0, 10, CS, ['CSEN 502']),
  c('DMET 1001', 'Image Processing', 2, 2, 0, 10, DM, ['DMET 603']),
  c('DMET 1002', 'Advanced Media Lab', 0, 0, 4, 10, DM),
  c('DMET 1003', 'Audio and Acoustics', 2, 2, 0, 10, DM, ['DMET 603', 'COMM 401']),
];

// The sheet says these are usually assigned during semesters 1-4; distribute them across those terms.
const languages = [
  c('AS 102', 'English for Academic Purposes', 2, 0, 0, 1, ALL, [], 'huma'),
  c('DE 101', 'German 1', 4, 0, 0, 1, ALL, [], 'huma'),
  c('SM 101', 'Scientific Methods', 2, 0, 0, 2, ALL, [], 'huma'),
  c('DE 202', 'German 2', 4, 0, 0, 2, ALL, [], 'huma'),
  c('CPS 402', 'Communication and Presentation Skills', 2, 0, 0, 3, ALL, [], 'huma'),
  c('DE 303', 'German 3', 4, 0, 0, 3, ALL, [], 'huma'),
  c('RPW 401', 'Research Paper Writing', 2, 0, 0, 4, ALL, [], 'huma'),
  c('DE 404', 'German 4', 4, 0, 0, 4, ALL, [], 'huma'),
];

// PLACEHOLDER electives (the sheet only says "Elective I/II"). Replace names/codes with your own.
const electiveNames = [
  'Machine Learning', 'Cloud Computing', 'Mobile Application Development', 'Information Retrieval',
  'Cryptography', 'Data Mining', 'Game Development', 'Human-Computer Interaction',
  'Distributed Systems', 'Natural Language Processing',
];
const electives = electiveNames.map((n, i) => ({
  ...c(`ELEC ${901 + i}`, n, 2, 2, 0, 9, ALL, [], 'elective'),
  offeringSeason: ['Winter', 'Spring'],
}));

module.exports = [...core, ...languages, ...electives];
