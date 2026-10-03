const request = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const Course = require('../src/models/Course');
const app = require('../src/app');
const { validateCourse } = require('../src/controllers/courseController');

jest.mock('../src/models/User', () => ({ findById: jest.fn() }));
jest.mock('../src/models/Course', () => ({
  find: jest.fn(), findById: jest.fn(), findOne: jest.fn(), create: jest.fn(),
}));

const COURSE_ID = '64b0000000000000000000cc';
const validCourse = {
  code: 'CSEN 704',
  name: 'Advanced Computer Lab',
  creditHours: 4,
  lectureHours: 0,
  tutorialHours: 0,
  labHours: 4,
  type: 'core',
  faculty: 'MET',
  majors: ['CS'],
  recommendedSemester: 7,
  offeringSeason: ['Winter'],
  prerequisites: ['CSEN 603'],
};

const query = (doc) => {
  const result = Promise.resolve(doc);
  result.select = () => Promise.resolve(doc);
  return result;
};

const loginAs = (role) => {
  const user = { _id: 'user-id', role, isActive: true };
  User.findById.mockReturnValue(query(user));
  return `Bearer ${jwt.sign({ id: 'user-id' }, process.env.JWT_SECRET)}`;
};

beforeEach(() => {
  process.env.JWT_SECRET = 'test-secret';
  jest.clearAllMocks();
});

describe('validateCourse', () => {
  it('normalizes valid course values and calculates total hours', () => {
    const { values, errors } = validateCourse({ ...validCourse, prerequisites: 'CSEN 603, CSEN 603' });
    expect(errors).toEqual({});
    expect(values).toMatchObject({ code: 'CSEN 704', totalHours: 4, prerequisites: ['CSEN 603'] });
  });

  it('requires the identity, credit hours and valid enums', () => {
    const { errors } = validateCourse({ code: '', name: '', creditHours: '', type: 'optional' });
    expect(errors).toMatchObject({
      code: expect.any(String), name: expect.any(String), creditHours: expect.any(String), type: expect.any(String),
    });
  });

  it('rejects invalid hours, semesters and a self prerequisite', () => {
    const { errors } = validateCourse({
      ...validCourse, lectureHours: -1, recommendedSemester: 11, prerequisites: ['CSEN 704'],
    });
    expect(errors.lectureHours).toBeDefined();
    expect(errors.recommendedSemester).toBeDefined();
    expect(errors.prerequisites).toBeDefined();
  });
});

describe('GET /api/courses', () => {
  it('returns the catalogue sorted by course code to a logged-in user', async () => {
    const sort = jest.fn().mockResolvedValue([validCourse]);
    Course.find.mockReturnValue({ sort });

    const res = await request(app).get('/api/courses')
      .set('Authorization', loginAs('Normal Student'));

    expect(res.statusCode).toBe(200);
    expect(res.body).toHaveLength(1);
    expect(sort).toHaveBeenCalledWith({ code: 1 });
  });

  it('requires authentication', async () => {
    const res = await request(app).get('/api/courses');
    expect(res.statusCode).toBe(401);
    expect(Course.find).not.toHaveBeenCalled();
  });
});

describe('POST /api/courses', () => {
  it('lets an Administrator create a course', async () => {
    Course.findOne.mockResolvedValue(null);
    Course.create.mockImplementation(async (values) => ({ _id: COURSE_ID, ...values }));

    const res = await request(app).post('/api/courses')
      .set('Authorization', loginAs('Administrator')).send(validCourse);

    expect(res.statusCode).toBe(201);
    expect(Course.create).toHaveBeenCalledWith(expect.objectContaining({ code: 'CSEN 704', totalHours: 4 }));
  });

  it('blocks other roles', async () => {
    const res = await request(app).post('/api/courses')
      .set('Authorization', loginAs('Coordinator')).send(validCourse);
    expect(res.statusCode).toBe(403);
    expect(Course.create).not.toHaveBeenCalled();
  });

  it('returns field errors for invalid input', async () => {
    const res = await request(app).post('/api/courses')
      .set('Authorization', loginAs('Administrator')).send({ ...validCourse, code: '', creditHours: -1 });
    expect(res.statusCode).toBe(400);
    expect(res.body.errors.code).toBeDefined();
    expect(res.body.errors.creditHours).toBeDefined();
  });

  it('rejects a duplicate course code', async () => {
    Course.findOne.mockResolvedValue({ _id: 'existing' });
    const res = await request(app).post('/api/courses')
      .set('Authorization', loginAs('Administrator')).send(validCourse);
    expect(res.statusCode).toBe(409);
    expect(res.body.errors.code).toBeDefined();
  });
});

describe('PUT /api/courses/:id', () => {
  it('updates an existing course while preserving omitted fields', async () => {
    const course = { _id: COURSE_ID, ...validCourse, set: jest.fn(), save: jest.fn() };
    Course.findById.mockResolvedValue(course);
    Course.findOne.mockResolvedValue(null);

    const res = await request(app).put(`/api/courses/${COURSE_ID}`)
      .set('Authorization', loginAs('Administrator')).send({ name: 'Advanced Computing Lab' });

    expect(res.statusCode).toBe(200);
    expect(course.set).toHaveBeenCalledWith(expect.objectContaining({
      code: 'CSEN 704', name: 'Advanced Computing Lab', creditHours: 4,
    }));
    expect(course.save).toHaveBeenCalled();
  });

  it('returns 404 for an unknown course', async () => {
    Course.findById.mockResolvedValue(null);
    const res = await request(app).put(`/api/courses/${COURSE_ID}`)
      .set('Authorization', loginAs('Administrator')).send(validCourse);
    expect(res.statusCode).toBe(404);
  });
});
