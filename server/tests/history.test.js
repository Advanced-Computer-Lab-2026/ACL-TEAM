const request = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const Course = require('../src/models/Course');
const CourseRegistration = require('../src/models/CourseRegistration');
const MandatoryCourseRemovalRequest = require('../src/models/MandatoryCourseRemovalRequest');
const ExitExamDecision = require('../src/models/ExitExamDecision');
const Term = require('../src/models/Term');
const app = require('../src/app');

jest.mock('../src/models/User', () => ({ findById: jest.fn(), findOne: jest.fn() }));
jest.mock('../src/models/Course', () => ({ find: jest.fn() }));
jest.mock('../src/models/CourseRegistration', () => ({ find: jest.fn() }));
jest.mock('../src/models/MandatoryCourseRemovalRequest', () => ({ find: jest.fn() }));
jest.mock('../src/models/ExitExamDecision', () => ({ findOne: jest.fn() }));
jest.mock('../src/models/Term', () => ({ findOne: jest.fn() }));

const STUDENT_ID = '64b0000000000000000000bb';
const ADVISOR_ID = '64b0000000000000000000aa';

function query(value) {
  const result = typeof value === 'function' ? value : () => value;
  const chain = {
    select: () => chain,
    populate: () => chain,
    sort: () => chain,
    lean: () => chain,
    then: (resolve, reject) => Promise.resolve().then(result).then(resolve, reject),
  };
  return chain;
}

const student = {
  _id: STUDENT_ID,
  studentId: '64-20001',
  fullName: 'Omar Hassan',
  role: 'Advising Student',
  advisor: { _id: ADVISOR_ID, fullName: 'Dr. Laila Mansour', email: 'laila@guc.edu.eg' },
  major: 'CS',
  faculty: 'MET',
  gpa: 2.5,
  currentSemester: 5,
  isActive: true,
  tokenVersion: 0,
};

const course = (code, extra = {}) => ({
  _id: code,
  code,
  name: `${code} course`,
  creditHours: 3,
  ...extra,
});

function registration(code, result, extra = {}) {
  const now = Date.now();
  return {
    _id: `${code}-${result || 'current'}`,
    student: STUDENT_ID,
    status: 'registered',
    academicResult: result,
    grade: result === 'passed' ? 'A' : null,
    offering: { course: course(code) },
    term: {
      name: 'Winter',
      academicYear: '2026/2027',
      termStart: result ? new Date(now - 1000 * 60 * 60 * 24 * 200) : new Date(now - 1000 * 60 * 60 * 24),
      termEnd: result ? new Date(now - 1000 * 60 * 60 * 24 * 100) : new Date(now + 1000 * 60 * 60 * 24),
    },
    ...extra,
  };
}

let callerRole;
let registrations;
let catalog;

const token = () => jwt.sign(
  { id: callerRole === 'Advising Student' ? STUDENT_ID : ADVISOR_ID },
  process.env.JWT_SECRET
);

beforeEach(() => {
  process.env.JWT_SECRET = 'history-test-secret';
  callerRole = 'Advising Student';
  registrations = [
    registration('CSEN 102', 'passed'),
    registration('CSEN 201', 'failed'),
    registration('CSEN 301', 'unattended'),
    registration('CSEN 401', 'failed', { removalApproval: { approved: true } }),
    registration('CSEN 501', null),
  ];
  catalog = [
    course('CSEN 102', { type: 'core', prerequisites: [], offeringSeason: ['Winter'] }),
    course('CSEN 201', { type: 'core', prerequisites: ['CSEN 102'], offeringSeason: ['Spring'] }),
    course('CSEN 301', { type: 'core', prerequisites: ['CSEN 201'], offeringSeason: ['Winter'] }),
    course('CSEN 401', { type: 'core', prerequisites: [], offeringSeason: ['Spring'] }),
    course('CSEN 501', { type: 'core', prerequisites: [], offeringSeason: ['Winter'] }),
    course('CSEN 601', { type: 'core', prerequisites: [], offeringSeason: ['Spring'] }),
    course('ELEC 901', { type: 'elective', prerequisites: [], offeringSeason: ['Summer'] }),
  ];

  User.findById.mockImplementation((id) => query(() => (
    String(id) === STUDENT_ID
      ? student
      : { _id: ADVISOR_ID, role: callerRole, isActive: true, tokenVersion: 0 }
  )));
  User.findOne.mockImplementation(() => query(student));
  CourseRegistration.find.mockImplementation(() => query(registrations));
  MandatoryCourseRemovalRequest.find.mockImplementation(() => query([]));
  ExitExamDecision.findOne.mockImplementation(() => query(null));
  Course.find.mockImplementation(() => query(catalog));
  Term.findOne.mockImplementation(() => query({
    termStart: new Date(Date.now() - 1000 * 60 * 60 * 24),
    termEnd: new Date(Date.now() + 1000 * 60 * 60 * 24),
  }));
});

describe('academic history API', () => {
  it('returns real registration outcomes and curriculum-derived remaining courses for the student', async () => {
    const response = await request(app)
      .get('/api/history/me')
      .set('Authorization', `Bearer ${token()}`);

    expect(response.status).toBe(200);
    expect(response.body.student).toMatchObject({
      studentId: '64-20001',
      advisor: { fullName: 'Dr. Laila Mansour' },
      major: 'CS',
      gpa: 2.5,
      completedHours: 3,
      currentSemester: 5,
    });
    expect(response.body.completedCourses).toEqual([
      expect.objectContaining({ code: 'CSEN 102', grade: 'A', term: 'Winter 2026/2027' }),
    ]);
    expect(response.body.currentCourses).toEqual([
      expect.objectContaining({ code: 'CSEN 501' }),
    ]);
    expect(response.body.remainingCourses.map(({ code }) => code)).toEqual(['CSEN 201', 'CSEN 301', 'CSEN 601']);
    expect(response.body.electiveOptions.map(({ code }) => code)).toEqual(['ELEC 901']);
  });

  it('does not count passed courses from the current or a future term as completed', async () => {
    const day = 1000 * 60 * 60 * 24;
    registrations.push(
      registration('CSEN 601', 'passed', {
        _id: 'current-term-pass',
        term: { name: 'Winter', academicYear: '2026/2027', termStart: new Date(Date.now() - day), termEnd: new Date(Date.now() + day) },
      }),
      registration('CSEN 701', 'passed', {
        _id: 'future-term-pass',
        term: { name: 'Spring', academicYear: '2026/2027', termStart: new Date(Date.now() + 30 * day), termEnd: new Date(Date.now() + 120 * day) },
      }),
    );
    const response = await request(app)
      .get('/api/history/me')
      .set('Authorization', `Bearer ${token()}`);

    expect(response.status).toBe(200);
    expect(response.body.completedCourses.map(({ code }) => code)).toEqual(['CSEN 102']);
    expect(response.body.student.completedHours).toBe(3);
  });

  it('returns uncompleted mandatory courses and excludes passed, current and approved removals', async () => {
    callerRole = 'Coordinator';
    const response = await request(app)
      .get(`/api/history/student/${STUDENT_ID}/mandatory-courses`)
      .set('Authorization', `Bearer ${token()}`);

    expect(response.status).toBe(200);
    expect(response.body.courses.map(({ code, status }) => ({ code, status }))).toEqual([
      { code: 'CSEN 201', status: 'failed' },
      { code: 'CSEN 301', status: 'unattended' },
      { code: 'CSEN 601', status: 'not attempted' },
    ]);
  });

  it('omits the single failed course covered by a passed exit exam', async () => {
    callerRole = 'Advisor';
    ExitExamDecision.findOne.mockImplementation(() => query({
      courseCode: 'CSEN 201',
      decision: 'Passed',
    }));

    const response = await request(app)
      .get(`/api/history/student/${STUDENT_ID}`)
      .set('Authorization', `Bearer ${token()}`);

    expect(response.status).toBe(200);
    expect(response.body.remainingCourses.map(({ code }) => code)).not.toContain('CSEN 201');
    expect(response.body.exitExamSubstitution).toEqual({ courseCode: 'CSEN 201', decision: 'Passed' });
    expect(response.body.failedCourses.map(({ code }) => code)).not.toContain('CSEN 201');
  });

  it('hides an unattempted course after the coordinator approves its removal request', async () => {
    callerRole = 'Coordinator';
    MandatoryCourseRemovalRequest.find.mockImplementation(() => query([{ courseCode: 'CSEN 201' }]));

    const response = await request(app)
      .get(`/api/history/student/${STUDENT_ID}/mandatory-courses`)
      .set('Authorization', `Bearer ${token()}`);

    expect(response.status).toBe(200);
    expect(response.body.courses.map(({ code }) => code)).toEqual(['CSEN 301', 'CSEN 601']);
  });

  it('allows a normal student to read their own academic history', async () => {
    callerRole = 'Normal Student';
    User.findById.mockImplementation(() => query({ ...student, role: 'Normal Student' }));
    const response = await request(app)
      .get('/api/history/me')
      .set('Authorization', `Bearer ${token()}`);

    expect(response.status).toBe(200);
    expect(response.body.completedCourses[0]).toMatchObject({ grade: 'A', numericGrade: 1 });
  });
});
