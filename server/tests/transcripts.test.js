const request = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const Term = require('../src/models/Term');
const CourseRegistration = require('../src/models/CourseRegistration');
const app = require('../src/app');

jest.mock('../src/models/User', () => ({ findById: jest.fn(), findOne: jest.fn() }));
jest.mock('../src/models/Term', () => ({ find: jest.fn() }));
jest.mock('../src/models/CourseRegistration', () => ({ find: jest.fn() }));

const student = {
  _id: '64b0000000000000000000bb', studentId: '64-20004', fullName: 'Mariam Sherif',
  role: 'Advising Student', major: 'DMET', isActive: true, tokenVersion: 0,
};
const terms = [
  { _id: 'spring', name: 'Spring', academicYear: '2023/2024' },
  { _id: 'winter', name: 'Winter', academicYear: '2023/2024' },
  { _id: 'middle', name: 'Winter', academicYear: '2024/2025' },
  { _id: 'later', name: 'Winter', academicYear: '2025/2026' },
  { _id: 'current', name: 'Winter', academicYear: '2026/2027' },
];
const record = (term, code, academicResult, grade) => ({
  student: student._id, term, academicResult, grade, status: 'registered',
  offering: { course: { code, name: `${code} course`, creditHours: 3 } },
});

function query(value) {
  const chain = {
    select: () => chain,
    populate: () => chain,
    lean: () => chain,
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
  };
  return chain;
}

let caller;
let records;
const get = (url) => request(app).get(url).set('Authorization', `Bearer ${jwt.sign({ id: caller._id }, process.env.JWT_SECRET)}`);

beforeEach(() => {
  jest.clearAllMocks();
  process.env.JWT_SECRET = 'transcript-test-secret';
  caller = student;
  records = [
    record('winter', 'MATH 103', 'passed'),
    record('winter', 'CSEN 102', 'passed', 'A'),
    record('spring', 'CSEN 202', 'failed', 'F'),
    record('spring', 'PHYS 202', 'unattended'),
    record('later', 'CSEN 501', 'passed'),
    record('current', 'CSEN 701'),
  ];
  User.findById.mockImplementation(() => query(caller));
  User.findOne.mockImplementation(() => query(student));
  Term.find.mockImplementation((filter) => query(terms.filter((term) => (
    (!filter.academicYear || term.academicYear === filter.academicYear)
    && (!filter._id || filter._id.$in.includes(term._id))
  ))));
  CourseRegistration.find.mockImplementation((filter) => query(records.filter((r) => (
    r.student === filter.student && (
      filter.$or[0].academicResult.$in.includes(r.academicResult)
      || (r.status === filter.$or[1].status && r.academicResult == null)
    )
    && (!filter.term || filter.term.$in.includes(r.term))
  ))));
});

it('lists attended years with completed results and current enrollment, including passes without grades', async () => {
  const res = await get('/api/transcripts/years');
  expect(res.status).toBe(200);
  expect(res.body.years).toEqual(['2026/2027', '2025/2026', '2023/2024']);
  expect(CourseRegistration.find).toHaveBeenCalledWith({
    student: student._id,
    $or: [
      { academicResult: { $in: ['passed', 'failed', 'unattended'] } },
      { status: 'registered', academicResult: null },
    ],
  });
});

it('shows three completed academic years and the current fourth year', async () => {
  records.push(record('middle', 'CSEN 403', 'passed', 'B+'));
  const res = await get('/api/transcripts/years');
  expect(res.status).toBe(200);
  expect(res.body.years).toEqual(['2026/2027', '2025/2026', '2024/2025', '2023/2024']);
});

it('groups registration outcomes by term and preserves missing grades', async () => {
  const res = await get('/api/transcripts?academicYear=2023/2024');
  expect(res.status).toBe(200);
  expect(res.body.terms.map((term) => term.name)).toEqual(['Winter', 'Spring']);
  expect(res.body.terms[0].courses).toEqual([
    expect.objectContaining({ code: 'CSEN 102', result: 'passed', grade: 'A', numericGrade: 1 }),
    expect.objectContaining({ code: 'MATH 103', result: 'passed', grade: null }),
  ]);
  expect(res.body.terms[1].courses).toEqual([
    expect.objectContaining({ code: 'CSEN 202', result: 'failed', grade: 'F', numericGrade: 5 }),
    expect.objectContaining({ code: 'PHYS 202', result: 'unattended', grade: null }),
  ]);
});

it('shows current enrollment without a final grade and excludes missing course links or dropped enrollments', async () => {
  records.push({ ...record('current', 'missing', 'passed'), offering: null });
  records.push({ ...record('middle', 'CSEN 403'), status: 'dropped' });
  records.find((r) => r.term === 'current' && r.offering?.course?.code === 'CSEN 701').grade = 'F';
  const years = await get('/api/transcripts/years');
  expect(years.body.years).toContain('2026/2027');
  expect(years.body.years).not.toContain('2024/2025');
  const res = await get('/api/transcripts?academicYear=2026/2027');
  expect(res.status).toBe(200);
  expect(res.body.terms).toHaveLength(1);
  expect(res.body.terms[0].courses).toEqual([
    expect.objectContaining({ code: 'CSEN 701', result: 'in_progress', grade: null, numericGrade: null }),
  ]);
});

it('downloads a PDF using registration results without requiring grades', async () => {
  const res = await get('/api/transcripts/pdf?academicYear=2025/2026');
  expect(res.status).toBe(200);
  expect(res.headers['content-type']).toMatch(/application\/pdf/);
  expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');
});

it('downloads a PDF for the current year with enrolled courses', async () => {
  const res = await get('/api/transcripts/pdf?academicYear=2026/2027');
  expect(res.status).toBe(200);
  expect(res.headers['content-type']).toMatch(/application\/pdf/);
  expect(res.body.subarray(0, 5).toString()).toBe('%PDF-');
});

it('still blocks a student from viewing another student transcript', async () => {
  User.findOne.mockImplementation(() => query({ ...student, _id: '64b0000000000000000000cc' }));
  const res = await get('/api/transcripts/years?student=64-20005');
  expect(res.status).toBe(403);
  expect(CourseRegistration.find).not.toHaveBeenCalled();
});

it('allows a normal student to view their transcript after GPA reclassification', async () => {
  caller = { ...student, role: 'Normal Student' };
  const res = await get('/api/transcripts?academicYear=2023/2024');
  expect(res.status).toBe(200);
  expect(res.body.terms[0].courses).toHaveLength(2);
});

it('blocks a normal student from looking up someone else', async () => {
  caller = { ...student, role: 'Normal Student' };
  User.findOne.mockImplementation(() => query({ ...student, _id: '64b0000000000000000000cc' }));
  expect((await get('/api/transcripts/years?student=64-20005')).status).toBe(403);
});
