const request = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const Course = require('../src/models/Course');
const CourseOffering = require('../src/models/CourseOffering');
const CourseRegistration = require('../src/models/CourseRegistration');
const MandatoryCourseRemovalRequest = require('../src/models/MandatoryCourseRemovalRequest');
const AdvisingScheduleDraft = require('../src/models/AdvisingScheduleDraft');
const app = require('../src/app');
const ROLES = require('../src/constants/roles');

jest.mock('../src/models/User', () => ({
  findById: jest.fn(),
  findOne: jest.fn(),
  find: jest.fn(),
}));
jest.mock('../src/models/Course', () => ({ find: jest.fn(), findOne: jest.fn() }));
jest.mock('../src/models/CourseOffering', () => ({ find: jest.fn() }));
jest.mock('../src/models/CourseRegistration', () => ({ find: jest.fn(), updateMany: jest.fn() }));
jest.mock('../src/models/MandatoryCourseRemovalRequest', () => ({
  find: jest.fn(),
  findById: jest.fn(),
  create: jest.fn(),
}));
jest.mock('../src/models/AdvisingScheduleDraft', () => ({ updateOne: jest.fn() }));

const coordinatorId = '507f1f77bcf86cd799439011';
const advisorId = '507f191e810c19729de860ea';
const studentObjectId = '507f191e810c19729de860eb';
const requestId = '507f191e810c19729de860ec';
const coordinator = { _id: coordinatorId, role: ROLES.COORDINATOR, isActive: true, tokenVersion: 0 };
const advisor = { _id: advisorId, role: ROLES.ADVISOR, isActive: true, tokenVersion: 0 };
const student = {
  _id: studentObjectId,
  studentId: '64-12345',
  fullName: 'Test Student',
  role: ROLES.ADVISING_STUDENT,
  advisor: advisorId,
  faculty: 'MET',
  major: 'CS',
};
const failedRegistration = {
  student: studentObjectId,
  status: 'registered',
  academicResult: 'failed',
  offering: { course: { _id: 'course-201', code: 'CSEN 201', name: 'Course 201', creditHours: 3 } },
  term: { _id: 'term-1', termStart: new Date('2026-01-01'), termEnd: new Date('2026-02-01') },
};

function query(value) {
  const chain = {
    select: jest.fn(() => chain),
    populate: jest.fn(() => chain),
    sort: jest.fn(() => chain),
    lean: jest.fn(() => Promise.resolve(value)),
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
  };
  return chain;
}

const tokenFor = (id) => jwt.sign({ id }, process.env.JWT_SECRET);
const authHeader = (id) => ({ Authorization: `Bearer ${tokenFor(id)}` });

beforeEach(() => {
  process.env.JWT_SECRET = 'removal-request-test-secret';
  jest.clearAllMocks();
  User.findById.mockImplementation((id) => query(String(id) === coordinatorId ? coordinator : student));
  User.findOne.mockReturnValue(query(student));
  User.find.mockReturnValue(query([advisor]));
  Course.findOne.mockReturnValue(query({
    _id: 'course-201',
    code: 'CSEN 201',
    name: 'Course 201',
  }));
  Course.find.mockReturnValue(query([
    { _id: 'course-201', code: 'CSEN 201', name: 'Course 201', type: 'core', creditHours: 3 },
    { _id: 'course-301', code: 'CSEN 301', name: 'Course 301', type: 'core', creditHours: 3 },
  ]));
  CourseRegistration.find.mockReturnValue(query([failedRegistration]));
  CourseOffering.find.mockReturnValue({ distinct: jest.fn().mockResolvedValue(['offering-201']) });
  CourseRegistration.updateMany.mockResolvedValue({});
  AdvisingScheduleDraft.updateOne.mockResolvedValue({});
  MandatoryCourseRemovalRequest.create.mockImplementation(async (values) => ({
    _id: requestId,
    ...values,
    status: 'Pending',
  }));
  MandatoryCourseRemovalRequest.find.mockReturnValue(query([{
    _id: requestId,
    student,
    advisor,
    course: { code: 'CSEN 201', name: 'Course 201' },
    courseCode: 'CSEN 201',
    status: 'Pending',
    reason: 'Incorrect designation',
  }]));
  MandatoryCourseRemovalRequest.findById.mockImplementation(() => {
    const record = {
      _id: requestId,
      student: studentObjectId,
      advisor: advisorId,
      course: 'course-201',
      courseCode: 'CSEN 201',
      status: 'Pending',
      save: jest.fn().mockResolvedValue(undefined),
    };
    const details = {
      ...record,
      student,
      advisor,
      course: { code: 'CSEN 201', name: 'Course 201' },
      populate: jest.fn(() => details),
      lean: jest.fn().mockResolvedValue({
        ...record,
        student,
        advisor,
        course: { code: 'CSEN 201', name: 'Course 201' },
      }),
    };
    return details;
  });
});

describe('mandatory course removal requests', () => {
  it('lets an advisor submit a request for a failed mandatory course', async () => {
    User.findById.mockImplementation((id) => query(String(id) === advisorId ? advisor : student));
    MandatoryCourseRemovalRequest.find.mockReturnValueOnce(query([]));

    const response = await request(app)
      .post('/api/mandatory-course-removal-requests')
      .set(authHeader(advisorId))
      .send({
        studentId: student.studentId,
        courseCode: 'CSEN 201',
        reasonType: 'First makeup eligibility',
        reason: 'The designation is incorrect.',
      });

    expect(response.status).toBe(201);
    expect(MandatoryCourseRemovalRequest.create).toHaveBeenCalledWith(expect.objectContaining({
      student: studentObjectId,
      advisor: advisorId,
      courseCode: 'CSEN 201',
      reasonType: 'First makeup eligibility',
    }));
  });

  it('lets an advisor request removal of an unattempted required course for the 157-hour exception', async () => {
    User.findById.mockImplementation((id) => query(String(id) === advisorId ? advisor : student));
    MandatoryCourseRemovalRequest.find.mockReturnValueOnce(query([]));
    Course.findOne.mockReturnValue(query({
      _id: 'course-301',
      code: 'CSEN 301',
      name: 'Course 301',
    }));
    CourseRegistration.find.mockReturnValue(query([
      failedRegistration,
      ...Array.from({ length: 53 }, (_, index) => ({
        academicResult: 'passed',
        offering: { course: { code: `PASSED ${index}`, creditHours: 3 } },
      })),
    ]));

    const response = await request(app)
      .post('/api/mandatory-course-removal-requests')
      .set(authHeader(advisorId))
      .send({
        studentId: student.studentId,
        courseCode: 'CSEN 301',
        reasonType: 'First makeup eligibility',
        reason: 'Please review whether this course was incorrectly designated as mandatory.',
      });

    expect(response.status).toBe(201);
    expect(MandatoryCourseRemovalRequest.create).toHaveBeenCalledWith(expect.objectContaining({
      courseCode: 'CSEN 301',
      reasonType: 'First makeup eligibility',
      status: 'Pending',
    }));
  });

  it('lets the coordinator load the request list and open a request', async () => {
    const listResponse = await request(app)
      .get('/api/mandatory-course-removal-requests')
      .set(authHeader(coordinatorId));
    expect(listResponse.status).toBe(200);
    expect(listResponse.body.requests).toHaveLength(1);

    const detailsResponse = await request(app)
      .get(`/api/mandatory-course-removal-requests/${requestId}`)
      .set(authHeader(coordinatorId));
    expect(detailsResponse.status).toBe(200);
    expect(detailsResponse.body.course.code).toBe('CSEN 201');
  });

  it.each(['Approved', 'Rejected'])('lets the coordinator record a %s decision', async (status) => {
    const response = await request(app)
      .patch(`/api/mandatory-course-removal-requests/${requestId}`)
      .set(authHeader(coordinatorId))
      .send({ status });

    expect(response.status).toBe(200);
    expect(response.body.request).toMatchObject({
      status,
      reviewedBy: coordinatorId,
    });
    if (status === 'Approved') {
      expect(CourseRegistration.updateMany).toHaveBeenCalled();
      expect(AdvisingScheduleDraft.updateOne).toHaveBeenCalled();
    }
  });

  // Req 69 - approval removes the course from the mandatory list and any unprocessed draft;
  // rejection leaves it mandatory.
  it('removes an approved course only from unprocessed drafts and keeps the response note', async () => {
    const response = await request(app)
      .patch(`/api/mandatory-course-removal-requests/${requestId}`)
      .set(authHeader(coordinatorId))
      .send({ status: 'Approved', responseNote: 'Second makeup applies.' });

    expect(response.status).toBe(200);
    expect(response.body.request.responseNote).toBe('Second makeup applies.');
    expect(AdvisingScheduleDraft.updateOne).toHaveBeenCalledWith(
      expect.objectContaining({ status: { $ne: 'Processed' } }),
      { $pull: { courses: { courseCode: 'CSEN 201' } } }
    );
  });

  it('leaves a rejected course mandatory and in the draft', async () => {
    const response = await request(app)
      .patch(`/api/mandatory-course-removal-requests/${requestId}`)
      .set(authHeader(coordinatorId))
      .send({ status: 'Rejected', responseNote: 'The failure stands.' });

    expect(response.status).toBe(200);
    expect(response.body.request.responseNote).toBe('The failure stands.');
    expect(CourseRegistration.updateMany).not.toHaveBeenCalled();
    expect(AdvisingScheduleDraft.updateOne).not.toHaveBeenCalled();
  });

  it('refuses to decide a request twice', async () => {
    const pending = MandatoryCourseRemovalRequest.findById.getMockImplementation();
    MandatoryCourseRemovalRequest.findById.mockImplementation(() => ({ ...pending(), status: 'Approved' }));
    const again = await request(app)
      .patch(`/api/mandatory-course-removal-requests/${requestId}`)
      .set(authHeader(coordinatorId))
      .send({ status: 'Rejected' });
    expect(again.status).toBe(409);
    expect(AdvisingScheduleDraft.updateOne).not.toHaveBeenCalled();
  });
});
