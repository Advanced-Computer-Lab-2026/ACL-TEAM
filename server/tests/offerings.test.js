const request = require('supertest');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../src/models/User');
const Course = require('../src/models/Course');
const Term = require('../src/models/Term');
const CourseOffering = require('../src/models/CourseOffering');
const app = require('../src/app');
const { validateSlots } = require('../src/controllers/offeringController');

jest.mock('../src/models/User', () => ({ findById: jest.fn() }));

const COURSE_ID = new mongoose.Types.ObjectId();
const TERM_ID = new mongoose.Types.ObjectId();
const course = { _id: COURSE_ID, code: 'CSEN 704', name: 'Advanced Computer Lab', offeringSeason: ['Winter'] };
const term = { _id: TERM_ID, name: 'Winter', academicYear: '2026/2027' };
const validSlot = {
  type: 'Lab', groupNumber: 1, day: 'Sunday', startTime: '08:15', endTime: '09:45', room: 'C7.01', maxCapacity: 25,
};

const loginAs = (role) => {
  const user = { _id: 'u1', role, isActive: true };
  const query = Promise.resolve(user);
  query.select = () => Promise.resolve(user);
  User.findById.mockReturnValue(query);
  return `Bearer ${jwt.sign({ id: 'u1' }, process.env.JWT_SECRET)}`;
};

const chain = (value) => {
  const query = {
    populate: jest.fn(() => query), sort: jest.fn(() => query),
    then: (resolve, reject) => Promise.resolve(value).then(resolve, reject),
  };
  return query;
};

beforeEach(() => {
  process.env.JWT_SECRET = 'test-secret';
  jest.restoreAllMocks();
  jest.spyOn(Course, 'findById').mockResolvedValue(course);
  jest.spyOn(Term, 'findById').mockResolvedValue(term);
  jest.spyOn(CourseOffering, 'findOne').mockResolvedValue(null);
  jest.spyOn(CourseOffering, 'find').mockImplementation(() => chain([]));
});

describe('validateSlots', () => {
  it('normalizes a valid slot', () => {
    const result = validateSlots([{ ...validSlot, groupNumber: '1', maxCapacity: '25' }]);
    expect(result.errors).toEqual({});
    expect(result.slots[0]).toMatchObject({ groupNumber: 1, maxCapacity: 25, assignedCount: 0 });
  });

  it('requires a slot and validates its values', () => {
    expect(validateSlots([]).errors.slots).toBeDefined();
    const { errors } = validateSlots([{ ...validSlot, endTime: '07:00', room: '', maxCapacity: 0 }]);
    expect(errors).toMatchObject({
      'slots.0.endTime': expect.any(String), 'slots.0.room': expect.any(String), 'slots.0.maxCapacity': expect.any(String),
    });
  });

  it('refuses duplicate groups and internal room clashes', () => {
    const { errors } = validateSlots([validSlot, { ...validSlot }]);
    expect(errors['slots.1.groupNumber']).toBeDefined();
    expect(errors['slots.1.room']).toBeDefined();
  });
});

describe('POST /api/offerings (req 22)', () => {
  const send = (body = {}) => request(app).post('/api/offerings')
    .set('Authorization', loginAs('Administrator'))
    .send({ course: COURSE_ID, term: TERM_ID, slots: [validSlot], ...body });

  it('creates an unpublished offering with initial slots', async () => {
    const createdId = new mongoose.Types.ObjectId();
    jest.spyOn(CourseOffering, 'create').mockResolvedValue({ _id: createdId });
    const result = { _id: createdId, course, term, published: false, slots: [validSlot] };
    jest.spyOn(CourseOffering, 'findById').mockImplementation(() => chain(result));

    const response = await send({ instructors: ['Dr. A'] });

    expect(response.statusCode).toBe(201);
    expect(CourseOffering.create).toHaveBeenCalledWith(expect.objectContaining({ published: false, instructors: ['Dr. A'] }));
    expect(response.body.course.code).toBe('CSEN 704');
  });

  it('is restricted to Administrators', async () => {
    const response = await request(app).post('/api/offerings')
      .set('Authorization', loginAs('Coordinator')).send({ course: COURSE_ID, term: TERM_ID, slots: [validSlot] });
    expect(response.statusCode).toBe(403);
  });

  it('refuses a course outside the term season', async () => {
    Course.findById.mockResolvedValue({ ...course, offeringSeason: ['Spring'] });
    const response = await send();
    expect(response.statusCode).toBe(400);
    expect(response.body.errors.course).toMatch(/not offered in Winter/);
  });

  it('refuses a duplicate offering', async () => {
    CourseOffering.findOne.mockResolvedValue({ _id: 'existing' });
    const response = await send();
    expect(response.statusCode).toBe(409);
    expect(response.body.errors.course).toBeDefined();
  });

  it('refuses a room clash with an existing offering', async () => {
    CourseOffering.find.mockImplementation(() => chain([{
      course: { code: 'MATH 103' }, instructors: [], slots: [{ ...validSlot, type: 'Lecture' }],
    }]));
    const response = await send();
    expect(response.statusCode).toBe(409);
    expect(response.body.clashes[0]).toMatch(/Room C7.01/);
  });
});

describe('GET offerings (req 23)', () => {
  it('lists offerings for a term', async () => {
    const offerings = [{ _id: '1', course: { code: 'CSEN 704' }, slots: [validSlot] }];
    CourseOffering.find.mockImplementation(() => chain(offerings));
    const response = await request(app).get(`/api/offerings/term/${TERM_ID}`)
      .set('Authorization', loginAs('Administrator'));
    expect(response.statusCode).toBe(200);
    expect(response.body[0].course.code).toBe('CSEN 704');
  });

  it('gets one offering with all slots', async () => {
    const offering = { _id: new mongoose.Types.ObjectId(), course, term, slots: [validSlot] };
    jest.spyOn(CourseOffering, 'findById').mockImplementation(() => chain(offering));
    const response = await request(app).get(`/api/offerings/${offering._id}`)
      .set('Authorization', loginAs('Administrator'));
    expect(response.statusCode).toBe(200);
    expect(response.body.slots).toHaveLength(1);
  });
});
