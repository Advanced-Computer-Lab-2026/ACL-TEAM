const controller = require('../src/controllers/standardScheduleGroupController');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const StandardScheduleGroup = require('../src/models/StandardScheduleGroup');
const User = require('../src/models/User');
const CourseOffering = require('../src/models/CourseOffering');
const CourseRegistration = require('../src/models/CourseRegistration');
const ROLES = require('../src/constants/roles');
const app = require('../src/app');

jest.mock('../src/models/StandardScheduleGroup', () => ({ find: jest.fn(), findById: jest.fn() }));
jest.mock('../src/models/User', () => ({ findById: jest.fn() }));
jest.mock('../src/models/CourseOffering', () => ({ find: jest.fn() }));
jest.mock('../src/models/CourseRegistration', () => ({ find: jest.fn(), deleteMany: jest.fn(), insertMany: jest.fn() }));

const GROUP = '507f1f77bcf86cd799439011';
const STUDENT = '507f191e810c19729de860eb';
const TERM = '507f191e810c19729de860ec';
const OFFERING = '507f191e810c19729de860ed';
const SLOT = '507f191e810c19729de860ee';
const COORDINATOR = '507f191e810c19729de860ef';

const response = () => {
  const res = { statusCode: 200, body: null };
  res.status = jest.fn((code) => { res.statusCode = code; return res; });
  res.json = jest.fn((body) => { res.body = body; return res; });
  return res;
};

function group(overrides = {}) {
  return {
    _id: GROUP, name: 'CS Semester 3 A', major: 'CS', semester: 3, published: true,
    term: { _id: TERM, name: 'Winter', academicYear: '2026/2027' },
    courses: [{ offering: OFFERING, slotIds: [SLOT] }], ...overrides,
  };
}

function offering(overrides = {}) {
  const slot = { _id: SLOT, assignedCount: 1, maxCapacity: 2 };
  return {
    _id: OFFERING, term: TERM, published: true, slots: { id: (id) => String(id) === SLOT ? slot : null }, save: jest.fn(), ...overrides,
  };
}

beforeEach(() => {
  process.env.JWT_SECRET = 'standard-schedule-group-test-secret';
  jest.clearAllMocks();
  StandardScheduleGroup.findById.mockReturnValue({ populate: jest.fn().mockResolvedValue(group()) });
  const student = { _id: STUDENT, fullName: 'Rana Khaled', role: ROLES.NORMAL_STUDENT, major: 'CS', currentSemester: 3, save: jest.fn() };
  User.findById.mockResolvedValue(student);
  CourseOffering.find.mockResolvedValue([offering()]);
  CourseRegistration.find.mockResolvedValue([{ offering: OFFERING, assignedSlots: [SLOT] }]);
  CourseRegistration.deleteMany.mockResolvedValue({ deletedCount: 1 });
  CourseRegistration.insertMany.mockResolvedValue([]);
});

describe('standard schedule group assignment', () => {
  it('replaces a normal student\'s term registrations with the published template', async () => {
    const req = { params: { groupId: GROUP, studentId: STUDENT } };
    const res = response();
    await controller.assignStudent(req, res);

    expect(res.statusCode).toBe(200);
    expect(CourseRegistration.deleteMany).toHaveBeenCalledWith({ student: STUDENT, term: TERM });
    expect(CourseRegistration.insertMany).toHaveBeenCalledWith([expect.objectContaining({
      student: STUDENT, offering: OFFERING, term: TERM, assignedSlots: [SLOT], standardScheduleGroup: GROUP, status: 'registered',
    })]);
    expect(User.findById.mock.results[0].value).resolves.toEqual(expect.any(Object));
    expect(res.body.student).toMatchObject({ standardScheduleGroup: GROUP, studyGroup: 'CS Semester 3 A', scheduleStatus: 'Processed', workflowStatus: 'Schedule Assigned' });
  });

  it.each([
    ['unpublished', group({ published: false }), undefined, 'Only a published standard schedule group can be assigned'],
    ['wrong cohort', group({ semester: 4 }), undefined, 'This student does not match the group major and semester'],
  ])('rejects a %s group before changing schedules', async (_label, scheduleGroup, _unused, message) => {
    StandardScheduleGroup.findById.mockReturnValue({ populate: jest.fn().mockResolvedValue(scheduleGroup) });
    const res = response();
    await controller.assignStudent({ params: { groupId: GROUP, studentId: STUDENT } }, res);
    expect(res.statusCode).toBe(409);
    expect(res.body.message).toBe(message);
    expect(CourseRegistration.deleteMany).not.toHaveBeenCalled();
  });

  it('does not assign when the resulting slot count would exceed capacity', async () => {
    CourseRegistration.find.mockResolvedValue([]);
    CourseOffering.find.mockResolvedValue([offering({ slots: { id: (id) => String(id) === SLOT ? { _id: SLOT, assignedCount: 2, maxCapacity: 2 } : null } })]);
    const res = response();
    await controller.assignStudent({ params: { groupId: GROUP, studentId: STUDENT } }, res);
    expect(res.statusCode).toBe(409);
    expect(CourseRegistration.deleteMany).not.toHaveBeenCalled();
  });
});

describe('Coordinator authorization', () => {
  const auth = (role) => `Bearer ${jwt.sign({ id: COORDINATOR, tokenVersion: 0 }, process.env.JWT_SECRET)}`;

  beforeEach(() => {
    const student = { _id: STUDENT, fullName: 'Rana Khaled', role: ROLES.NORMAL_STUDENT, major: 'CS', currentSemester: 3, save: jest.fn() };
    User.findById.mockImplementation((id) => {
      if (String(id) === COORDINATOR) {
        return { select: jest.fn().mockResolvedValue({ _id: COORDINATOR, role: ROLES.COORDINATOR, isActive: true, tokenVersion: 0 }) };
      }
      return Promise.resolve(student);
    });
  });

  it('allows a Coordinator to assign a published group to a normal student', async () => {
    const res = await request(app)
      .put(`/api/standard-schedule-groups/${GROUP}/students/${STUDENT}`)
      .set('Authorization', auth(ROLES.COORDINATOR));

    expect(res.status).toBe(200);
    expect(res.body.student).toMatchObject({ standardScheduleGroup: GROUP, scheduleStatus: 'Processed' });
    expect(CourseRegistration.insertMany).toHaveBeenCalled();
  });

  it('denies a non-Coordinator before a schedule is changed', async () => {
    User.findById.mockImplementation((id) => {
      if (String(id) === COORDINATOR) {
        return { select: jest.fn().mockResolvedValue({ _id: COORDINATOR, role: ROLES.ADVISOR, isActive: true, tokenVersion: 0 }) };
      }
      return Promise.resolve(null);
    });
    const res = await request(app)
      .put(`/api/standard-schedule-groups/${GROUP}/students/${STUDENT}`)
      .set('Authorization', auth(ROLES.ADVISOR));

    expect(res.status).toBe(403);
    expect(CourseRegistration.deleteMany).not.toHaveBeenCalled();
  });
});
