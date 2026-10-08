const request = require('supertest');
const jwt = require('jsonwebtoken');
const StandardScheduleGroup = require('../src/models/StandardScheduleGroup');
const CourseOffering = require('../src/models/CourseOffering');
const Term = require('../src/models/Term');
const User = require('../src/models/User');
const ROLES = require('../src/constants/roles');
const app = require('../src/app');
const { validateTemplate, templateName } = require('../src/controllers/standardScheduleTemplateController');

jest.mock('../src/models/StandardScheduleGroup', () => ({ find: jest.fn(), findById: jest.fn(), findOne: jest.fn(), create: jest.fn() }));
jest.mock('../src/models/CourseOffering', () => ({ find: jest.fn(), SLOT_TYPES: ['Lecture', 'Tutorial', 'Lab'] }));
jest.mock('../src/models/Term', () => ({ findById: jest.fn() }));
jest.mock('../src/models/User', () => ({ findById: jest.fn() }));

const TERM = '507f191e810c19729de860ec';
const OTHER_TERM = '507f191e810c19729de860aa';
const USER = '507f191e810c19729de860ef';
const OFF_A = '507f191e810c19729de86101';
const OFF_B = '507f191e810c19729de86102';
const ids = {
  aLec: '507f191e810c19729de86201', aTut: '507f191e810c19729de86202', aLab: '507f191e810c19729de86203',
  bLec: '507f191e810c19729de86204', bLec2: '507f191e810c19729de86205',
};

function slot(_id, type, day, startTime, endTime, groupNumber = 1) {
  return { _id, type, day, startTime, endTime, groupNumber, room: 'C7.01' };
}

function offering(_id, code, slots, overrides = {}) {
  return {
    _id, term: TERM, published: true, course: { _id: `${_id}c`, code, name: code },
    slots: Object.assign(slots, { id: (id) => slots.find((s) => String(s._id) === String(id)) || null }),
    ...overrides,
  };
}

let offerings;
function mockDb({ duplicate = null } = {}) {
  Term.findById.mockReturnValue({ select: jest.fn().mockResolvedValue({ _id: TERM }) });
  StandardScheduleGroup.findOne.mockReturnValue({ select: jest.fn().mockResolvedValue(duplicate) });
  CourseOffering.find.mockReturnValue({ populate: jest.fn().mockImplementation(() => Promise.resolve(offerings)) });
}

const body = (overrides = {}) => ({
  term: TERM, major: 'CS', semester: 5, groupNumber: 3, status: 'Draft',
  courses: [
    { offering: OFF_A, slotIds: [ids.aLec, ids.aTut, ids.aLab] },
    { offering: OFF_B, slotIds: [ids.bLec] },
  ],
  ...overrides,
});

beforeEach(() => {
  jest.clearAllMocks();
  offerings = [
    offering(OFF_A, 'CSEN 501', [
      slot(ids.aLec, 'Lecture', 'Sunday', '08:15', '09:45'),
      slot(ids.aTut, 'Tutorial', 'Monday', '10:00', '11:30'),
      slot(ids.aLab, 'Lab', 'Tuesday', '11:45', '13:15'),
    ]),
    offering(OFF_B, 'CSEN 502', [
      slot(ids.bLec, 'Lecture', 'Sunday', '10:00', '11:30'),
      slot(ids.bLec2, 'Lecture', 'Sunday', '09:00', '10:30', 2),
    ]),
  ];
  mockDb();
});

describe('validateTemplate (Req 28, 29)', () => {
  it('accepts a valid template and names it like the seeded groups', async () => {
    const result = await validateTemplate(body());
    expect(result.errors).toEqual([]);
    expect(result.value).toMatchObject({ major: 'CS', semester: 5, groupNumber: 3, name: 'CS Semester 5 C', published: false });
    expect(result.value.courses).toHaveLength(2);
    expect(templateName('DMET', 3, 1)).toBe('DMET Semester 3 A');
  });

  it('stores Published status as published: true', async () => {
    const result = await validateTemplate(body({ status: 'Published' }));
    expect(result.value.published).toBe(true);
  });

  it('rejects overlapping slots', async () => {
    const result = await validateTemplate(body({
      courses: [
        { offering: OFF_A, slotIds: [ids.aLec, ids.aTut, ids.aLab] },
        { offering: OFF_B, slotIds: [ids.bLec2] },
      ],
    }));
    expect(result.errors.join(' ')).toMatch(/overlaps/);
  });

  it('rejects an unpublished offering', async () => {
    offerings[1].published = false;
    const result = await validateTemplate(body());
    expect(result.errors.join(' ')).toMatch(/CSEN 502 is not published/);
  });

  it('rejects an offering from another term', async () => {
    offerings[1].term = OTHER_TERM;
    const result = await validateTemplate(body());
    expect(result.errors.join(' ')).toMatch(/not offered in the selected term/);
  });

  it('rejects a slot that belongs to a different offering', async () => {
    const result = await validateTemplate(body({
      courses: [{ offering: OFF_A, slotIds: [ids.aLec, ids.aTut, ids.bLec] }],
    }));
    expect(result.errors.join(' ')).toMatch(/does not belong to CSEN 501/);
  });

  it('rejects a course listed twice', async () => {
    const result = await validateTemplate(body({
      courses: [{ offering: OFF_B, slotIds: [ids.bLec] }, { offering: OFF_B, slotIds: [ids.bLec] }],
    }));
    expect(result.errors.join(' ')).toMatch(/more than once/);
  });

  it('requires one group of each offered slot type', async () => {
    const result = await validateTemplate(body({ courses: [{ offering: OFF_A, slotIds: [ids.aLec] }] }));
    expect(result.errors).toEqual(expect.arrayContaining(['Choose a tutorial group for CSEN 501', 'Choose a lab group for CSEN 501']));
    const two = await validateTemplate(body({ courses: [{ offering: OFF_B, slotIds: [ids.bLec, ids.bLec2] }] }));
    expect(two.errors.join(' ')).toMatch(/only one lecture group/);
  });

  it('rejects a duplicate term + major + semester + group as a conflict', async () => {
    mockDb({ duplicate: { _id: 'x' } });
    const result = await validateTemplate(body());
    expect(result.duplicate).toBe(true);
    expect(result.errors[0]).toMatch(/already exists/);
  });

  it('ignores the template itself when checking duplicates on update', async () => {
    await validateTemplate(body(), 'self-id');
    expect(StandardScheduleGroup.findOne).toHaveBeenCalledWith(expect.objectContaining({ _id: { $ne: 'self-id' } }));
  });

  it('rejects bad header fields', async () => {
    const result = await validateTemplate({ term: 'x', major: 'EE', semester: 0, groupNumber: 0, courses: [] });
    expect(result.errors).toHaveLength(5);
  });
});

describe('template routes are Coordinator only', () => {
  const token = `Bearer ${jwt.sign({ id: USER, tokenVersion: 0 }, process.env.JWT_SECRET || 'supersecretjwtkey_acl2026_dev')}`;
  const loginAs = (role) => User.findById.mockReturnValue({
    select: jest.fn().mockResolvedValue({ _id: USER, role, isActive: true, tokenVersion: 0 }),
  });

  it.each([ROLES.ADMINISTRATOR, ROLES.ADVISOR, ROLES.NORMAL_STUDENT])('denies %s from creating a template', async (role) => {
    loginAs(role);
    const res = await request(app).post('/api/standard-schedule-groups/templates').set('Authorization', token).send(body());
    expect(res.status).toBe(403);
    expect(StandardScheduleGroup.create).not.toHaveBeenCalled();
  });

  it('denies a non-Coordinator from updating a template', async () => {
    loginAs(ROLES.ADVISOR);
    const res = await request(app).put(`/api/standard-schedule-groups/templates/${OFF_A}`).set('Authorization', token).send(body());
    expect(res.status).toBe(403);
  });

  it('returns a clear 400 message to a Coordinator for an overlapping template', async () => {
    loginAs(ROLES.COORDINATOR);
    const res = await request(app).post('/api/standard-schedule-groups/templates').set('Authorization', token)
      .send(body({ courses: [{ offering: OFF_B, slotIds: [ids.bLec] }, { offering: OFF_A, slotIds: [ids.aLec, ids.aTut, ids.aLab] }, { offering: OFF_B, slotIds: [ids.bLec2] }] }));
    expect(res.status).toBe(400);
    expect(res.body.errors.length).toBeGreaterThan(0);
    expect(StandardScheduleGroup.create).not.toHaveBeenCalled();
  });

  it('returns 409 to a Coordinator for a duplicate template', async () => {
    loginAs(ROLES.COORDINATOR);
    mockDb({ duplicate: { _id: 'x' } });
    const res = await request(app).post('/api/standard-schedule-groups/templates').set('Authorization', token).send(body());
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/already exists/);
  });
});
