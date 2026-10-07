const request = require('supertest');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../src/models/User');
const Course = require('../src/models/Course');
const CourseOffering = require('../src/models/CourseOffering');
const app = require('../src/app');

jest.mock('../src/models/User', () => ({ findById: jest.fn() }));

const TERM = new mongoose.Types.ObjectId();
const course = (code) => new Course({ code, name: code, creditHours: 4, type: 'core' });

// A real (unsaved) offering document, with its course "populated"
const makeOffering = ({ code = 'CSEN 102', instructors = ['Dr. A'], slots = [], published = false } = {}) => {
  const o = new CourseOffering({ course: new mongoose.Types.ObjectId(), term: TERM, instructors, slots, published });
  o.course = course(code);
  o.save = jest.fn().mockResolvedValue(o);
  return o;
};
const slot = (over = {}) => ({
  type: 'Lecture', groupNumber: 1, day: 'Sunday', startTime: '08:15', endTime: '09:45',
  room: 'H1', maxCapacity: 100, assignedCount: 0, ...over,
});

const populated = (value) => ({ populate: jest.fn().mockResolvedValue(value) });
const chain = (value) => {
  const q = { populate: jest.fn(() => q), sort: jest.fn(() => q), then: (r, e) => Promise.resolve(value).then(r, e) };
  return q;
};

const loginAs = (role) => {
  const user = { _id: 'u1', role, isActive: true };
  const q = Promise.resolve(user);
  q.select = () => Promise.resolve(user);
  User.findById.mockReturnValue(q);
  return `Bearer ${jwt.sign({ id: 'u1' }, process.env.JWT_SECRET)}`;
};

let offering;
let others;
beforeEach(() => {
  process.env.JWT_SECRET = 'test-secret';
  jest.restoreAllMocks();
  offering = makeOffering({ slots: [slot(), slot({ type: 'Tutorial', room: 'C7.01', assignedCount: 20, maxCapacity: 25 })] });
  others = [];
  jest.spyOn(CourseOffering, 'findById').mockImplementation(() => populated(offering));
  jest.spyOn(CourseOffering, 'find').mockImplementation(() => chain(others));
  jest.spyOn(CourseOffering, 'updateOne').mockResolvedValue({ matchedCount: 1, modifiedCount: 1 });
  jest.spyOn(CourseOffering, 'deleteOne').mockResolvedValue({ deletedCount: 1 });
});

const lecture = () => offering.slots[0];
const tutorial = () => offering.slots[1];

describe('PATCH /api/offerings/:id/slots/:slotId (req 25)', () => {
  it('updates a slot', async () => {
    const res = await request(app).patch(`/api/offerings/${offering._id}/slots/${lecture()._id}`)
      .set('Authorization', loginAs('Administrator')).send({ day: 'Monday', room: 'H2' });
    expect(res.statusCode).toBe(200);
    const [filter, update] = CourseOffering.updateOne.mock.calls[0];
    expect(filter.slots.$elemMatch.assignedCount).toEqual({ $lte: 100 });
    expect(update.$set).toMatchObject({ 'slots.$.day': 'Monday', 'slots.$.room': 'H2' });
  });

  it('refuses a capacity below the assigned students', async () => {
    const res = await request(app).patch(`/api/offerings/${offering._id}/slots/${tutorial()._id}`)
      .set('Authorization', loginAs('Administrator')).send({ maxCapacity: 10 });
    expect(res.statusCode).toBe(400);
    expect(res.body.errors.maxCapacity).toMatch(/20 students/);
    expect(CourseOffering.updateOne).not.toHaveBeenCalled();
  });

  it('refuses invalid times', async () => {
    const res = await request(app).patch(`/api/offerings/${offering._id}/slots/${lecture()._id}`)
      .set('Authorization', loginAs('Administrator')).send({ startTime: '10:00', endTime: '09:00' });
    expect(res.body.errors.endTime).toMatch(/after the start/);
  });

  it('refuses a duplicate group number', async () => {
    const res = await request(app).patch(`/api/offerings/${offering._id}/slots/${tutorial()._id}`)
      .set('Authorization', loginAs('Administrator')).send({ type: 'Lecture' });
    expect(res.body.errors.groupNumber).toMatch(/already exists/);
  });

  it('refuses a room clash with another offering in the term', async () => {
    others = [makeOffering({ code: 'MATH 103', instructors: ['Dr. B'], slots: [slot({ room: 'H2', startTime: '09:00', endTime: '10:30', day: 'Monday' })] })];
    const res = await request(app).patch(`/api/offerings/${offering._id}/slots/${lecture()._id}`)
      .set('Authorization', loginAs('Administrator')).send({ day: 'Monday', room: 'H2' });
    expect(res.statusCode).toBe(409);
    expect(res.body.clashes[0]).toMatch(/Room H2 is already used by MATH 103/);
  });

  it('refuses an instructor teaching two lectures at once', async () => {
    others = [makeOffering({ code: 'MATH 103', instructors: ['Dr. A'], slots: [slot({ room: 'H9' })] })];
    const res = await request(app).patch(`/api/offerings/${offering._id}/slots/${lecture()._id}`)
      .set('Authorization', loginAs('Administrator')).send({ room: 'H1' });
    expect(res.statusCode).toBe(409);
    expect(res.body.clashes[0]).toMatch(/Dr. A already teaches MATH 103/);
  });

  it('is for Administrators only', async () => {
    const res = await request(app).patch(`/api/offerings/${offering._id}/slots/${lecture()._id}`)
      .set('Authorization', loginAs('Coordinator')).send({ room: 'H2' });
    expect(res.statusCode).toBe(403);
  });
});

describe('PATCH /api/offerings/:id (req 25)', () => {
  it('updates instructors and eligible groups', async () => {
    const res = await request(app).patch(`/api/offerings/${offering._id}`)
      .set('Authorization', loginAs('Administrator'))
      .send({ instructors: ['Dr. C', ' '], eligibleGroups: [{ major: 'CS', semester: 1 }] });
    expect(res.statusCode).toBe(200);
    expect(offering.instructors).toEqual(['Dr. C']);
    expect(offering.save).toHaveBeenCalled();
  });

  it('refuses an instructor clash', async () => {
    others = [makeOffering({ code: 'PHYS 101', instructors: ['Dr. C'], slots: [slot({ room: 'H5' })] })];
    const res = await request(app).patch(`/api/offerings/${offering._id}`)
      .set('Authorization', loginAs('Administrator')).send({ instructors: ['Dr. C'] });
    expect(res.statusCode).toBe(409);
    expect(offering.save).not.toHaveBeenCalled();
  });

  it('refuses an invalid eligible group', async () => {
    const res = await request(app).patch(`/api/offerings/${offering._id}`)
      .set('Authorization', loginAs('Administrator')).send({ eligibleGroups: [{ major: 'EE', semester: 1 }] });
    expect(res.statusCode).toBe(400);
  });
});

describe('DELETE offerings and slots (req 26)', () => {
  it('deletes an unused slot', async () => {
    const res = await request(app).delete(`/api/offerings/${offering._id}/slots/${lecture()._id}`)
      .set('Authorization', loginAs('Administrator'));
    expect(res.statusCode).toBe(200);
    expect(CourseOffering.updateOne.mock.calls[0][0].slots.$elemMatch.assignedCount).toBe(0);
  });

  it('refuses to delete a slot with assigned students', async () => {
    CourseOffering.updateOne.mockResolvedValue({ matchedCount: 0, modifiedCount: 0 });
    const res = await request(app).delete(`/api/offerings/${offering._id}/slots/${tutorial()._id}`)
      .set('Authorization', loginAs('Administrator'));
    expect(res.statusCode).toBe(409);
    expect(res.body.message).toMatch(/students assigned/);
  });

  it('deletes an offering without assigned students', async () => {
    const res = await request(app).delete(`/api/offerings/${offering._id}`).set('Authorization', loginAs('Administrator'));
    expect(res.statusCode).toBe(200);
  });

  it('refuses to delete an offering with assigned students', async () => {
    CourseOffering.deleteOne.mockResolvedValue({ deletedCount: 0 });
    const res = await request(app).delete(`/api/offerings/${offering._id}`).set('Authorization', loginAs('Administrator'));
    expect(res.statusCode).toBe(409);
  });
});

describe('PATCH /api/offerings/publication (req 27)', () => {
  const send = (body) => request(app).patch('/api/offerings/publication').set('Authorization', loginAs('Administrator')).send(body);

  it('publishes offerings that have slots and skips empty ones', async () => {
    const empty = makeOffering({ code: 'MATH 103' });
    others = [offering, empty];
    const res = await send({ ids: [offering._id, empty._id], published: true });
    expect(res.statusCode).toBe(200);
    expect(res.body.updated).toEqual(['CSEN 102']);
    expect(res.body.skipped[0]).toMatchObject({ code: 'MATH 103', reason: expect.stringMatching(/no lecture/) });
  });

  it('skips unpublishing an offering with scheduled students', async () => {
    offering.published = true;
    others = [offering];
    CourseOffering.updateOne.mockResolvedValue({ matchedCount: 0, modifiedCount: 0 });
    const res = await send({ ids: [offering._id], published: false });
    expect(res.body.updated).toEqual([]);
    expect(res.body.skipped[0].reason).toMatch(/already scheduled/);
  });

  it('validates the request', async () => {
    expect((await send({ ids: [], published: true })).statusCode).toBe(400);
    expect((await send({ ids: [offering._id], published: 'yes' })).statusCode).toBe(400);
  });
});
