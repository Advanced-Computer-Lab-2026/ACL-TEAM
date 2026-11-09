const request = require('supertest');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../src/models/User');
const Term = require('../src/models/Term');
const CourseOffering = require('../src/models/CourseOffering');
const app = require('../src/app');

jest.mock('../src/models/User', () => ({ findById: jest.fn() }));

const id = () => new mongoose.Types.ObjectId();
const WINTER_25 = { _id: id(), name: 'Winter', academicYear: '2025/2026', termStart: new Date('2025-09-01') };
const WINTER_26 = { _id: id(), name: 'Winter', academicYear: '2026/2027', termStart: new Date('2026-09-01') };
const SPRING_27 = { _id: id(), name: 'Spring', academicYear: '2026/2027', termStart: new Date('2027-02-01') };

const course = (code, seasons = ['Winter']) => ({ _id: id(), code, name: `${code} name`, offeringSeason: seasons });
const slot = (over = {}) => ({
  type: 'Lecture', groupNumber: 1, day: 'Sunday', startTime: '08:15', endTime: '09:45',
  room: 'H1', maxCapacity: 100, assignedCount: 0, ...over,
});
const offering = (c, term, { instructors = ['Dr. A'], slots = [slot()], published = true } = {}) => ({
  _id: id(), course: c, term: term._id, instructors, eligibleGroups: [{ major: 'CS', semester: 1 }], published, slots,
});

const CSEN = course('CSEN 102');
const MATH = course('MATH 103');
const PHYS = course('PHYS 101', ['Spring']); // catalogue says Spring only

let byTerm;
const loginAs = (role) => {
  const user = { _id: 'u1', role, isActive: true };
  const q = Promise.resolve(user);
  q.select = () => Promise.resolve(user);
  User.findById.mockReturnValue(q);
  return `Bearer ${jwt.sign({ id: 'u1' }, process.env.JWT_SECRET)}`;
};
const send = (body, role = 'Administrator') =>
  request(app).post('/api/offerings/duplicate').set('Authorization', loginAs(role)).send(body);
const body = (over = {}) => ({ sourceAcademicYear: '2025/2026', sourceSeason: 'Winter', targetTerm: String(WINTER_26._id), ...over });

beforeEach(() => {
  process.env.JWT_SECRET = 'test-secret';
  jest.restoreAllMocks();
  const terms = [WINTER_25, WINTER_26, SPRING_27];
  jest.spyOn(Term, 'findById').mockImplementation(async (tid) => terms.find((t) => String(t._id) === String(tid)) || null);
  jest.spyOn(Term, 'findOne').mockImplementation(async (q) => terms.find((t) => t.academicYear === q.academicYear && t.name === q.name) || null);
  byTerm = {
    [WINTER_25._id]: [
      offering(CSEN, WINTER_25, { slots: [slot({ assignedCount: 80 }), slot({ type: 'Tutorial', room: 'C7.01', maxCapacity: 25, assignedCount: 25 })] }),
      offering(MATH, WINTER_25, { instructors: ['Dr. B'], slots: [slot({ room: 'H2', startTime: '10:00', endTime: '11:30' })] }),
      offering(PHYS, WINTER_25, { instructors: ['Dr. C'], slots: [slot({ room: 'H3', day: 'Monday' })] }),
    ],
    [WINTER_26._id]: [],
  };
  jest.spyOn(CourseOffering, 'find').mockImplementation((q) => ({ populate: jest.fn().mockResolvedValue(byTerm[q.term] || []) }));
  jest.spyOn(CourseOffering, 'insertMany').mockImplementation(async (docs) => docs.map((d) => ({ ...d, _id: id() })));
});

describe('POST /api/offerings/duplicate (req 24)', () => {
  it('copies every offering as an unpublished draft without students', async () => {
    const res = await send(body());
    expect(res.statusCode).toBe(201);
    expect(res.body.created.map((c) => c.code)).toEqual(['CSEN 102', 'MATH 103', 'PHYS 101']);

    const docs = CourseOffering.insertMany.mock.calls[0][0];
    const csen = docs.find((d) => String(d.course) === String(CSEN._id));
    expect(csen.term).toBe(WINTER_26._id);
    expect(csen.published).toBe(false);
    expect(csen.instructors).toEqual(['Dr. A']);
    expect(csen.eligibleGroups).toEqual([{ major: 'CS', semester: 1 }]);
    expect(csen.slots[1]).toEqual({ type: 'Tutorial', groupNumber: 1, day: 'Sunday', startTime: '08:15', endTime: '09:45', room: 'C7.01', maxCapacity: 25 });
    expect(csen.slots.every((s) => !('assignedCount' in s))).toBe(true); // remaining capacity starts at maximum
  });

  it('previews without creating anything', async () => {
    const res = await send(body({ dryRun: true }));
    expect(res.statusCode).toBe(200);
    expect(res.body.dryRun).toBe(true);
    expect(res.body.created).toHaveLength(3);
    expect(CourseOffering.insertMany).not.toHaveBeenCalled();
  });

  it('skips courses already offered in the target term instead of overwriting them', async () => {
    byTerm[WINTER_26._id] = [offering(CSEN, WINTER_26, { slots: [slot({ room: 'H9', day: 'Thursday' })] })];
    const res = await send(body());
    expect(res.body.skipped).toEqual([expect.objectContaining({ code: 'CSEN 102', reason: expect.stringMatching(/already offered/) })]);
    expect(CourseOffering.insertMany.mock.calls[0][0]).toHaveLength(2);
  });

  it('flags room and instructor clashes with offerings already in the target term', async () => {
    byTerm[WINTER_26._id] = [offering(course('ELCT 201'), WINTER_26, { instructors: ['Dr. B'], slots: [slot({ room: 'H2', startTime: '10:30', endTime: '12:00' })] })];
    const res = await send(body({ dryRun: true }));
    const math = res.body.created.find((c) => c.code === 'MATH 103');
    expect(math.clashes).toEqual(expect.arrayContaining([expect.stringMatching(/^Room H2/), expect.stringMatching(/^Dr. B/)]));
    expect(res.body.created.find((c) => c.code === 'CSEN 102').clashes).toEqual([]);
    expect(res.body.flagged).toBeGreaterThan(0);
  });

  it('does not repeat clashes the copies already had with each other in the source term', async () => {
    byTerm[WINTER_25._id][1].slots = [slot()]; // MATH 103 now overlaps CSEN 102 (same room, same instructor? no)
    byTerm[WINTER_25._id][1].instructors = ['Dr. A'];
    const res = await send(body({ dryRun: true }));
    expect(res.body.created.every((c) => c.clashes.length === 0)).toBe(true);
    expect(res.body.flagged).toBe(1); // only PHYS 101's season warning
  });

  it('flags courses the catalogue does not list for the target season', async () => {
    const res = await send(body({ dryRun: true }));
    expect(res.body.created.find((c) => c.code === 'PHYS 101').warnings[0]).toMatch(/not list PHYS 101 as offered in Winter/);
  });

  it('reports courses another admin added meanwhile as skipped', async () => {
    CourseOffering.insertMany.mockImplementation(async (docs) => {
      const err = new Error('E11000 duplicate key'); err.code = 11000;
      err.insertedDocs = docs.filter((d) => String(d.course) !== String(MATH._id)).map((d) => ({ ...d, _id: id() }));
      throw err;
    });
    const res = await send(body());
    expect(res.body.created.map((c) => c.code)).toEqual(['CSEN 102', 'PHYS 101']);
    expect(res.body.skipped[0]).toMatchObject({ code: 'MATH 103', reason: expect.stringMatching(/meanwhile/) });
  });

  it('only copies from a previous term', async () => {
    const res = await send(body({ sourceAcademicYear: '2026/2027', sourceSeason: 'Spring' }));
    expect(res.statusCode).toBe(400);
    expect(res.body.message).toMatch(/not before/);
  });

  it('refuses the same source and target term', async () => {
    const res = await send(body({ sourceAcademicYear: '2026/2027' }));
    expect(res.statusCode).toBe(400);
    expect(res.body.errors.targetTerm).toBeDefined();
  });

  it('explains when the source term does not exist or has no offerings', async () => {
    expect((await send(body({ sourceSeason: 'Summer' }))).statusCode).toBe(404);
    byTerm[WINTER_25._id] = [];
    const res = await send(body());
    expect(res.statusCode).toBe(400);
    expect(res.body.message).toMatch(/no course offerings/);
  });

  it('validates the request', async () => {
    const res = await send({ sourceAcademicYear: '2025', sourceSeason: 'Autumn', targetTerm: 'x' });
    expect(res.statusCode).toBe(400);
    expect(Object.keys(res.body.errors).sort()).toEqual(['sourceAcademicYear', 'sourceSeason', 'targetTerm']);
  });

  it('is for Administrators only', async () => {
    expect((await send(body(), 'Coordinator')).statusCode).toBe(403);
  });
});
