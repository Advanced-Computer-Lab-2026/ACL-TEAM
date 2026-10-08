const controller = require('../src/controllers/scheduleSwapController');
const Term = require('../src/models/Term');
const StandardScheduleGroup = require('../src/models/StandardScheduleGroup');

jest.mock('../src/models/Term', () => ({ findOne: jest.fn() }));
jest.mock('../src/models/StandardScheduleGroup', () => ({ find: jest.fn() }));

const TERM = '507f191e810c19729de860ec';
const GROUP = '507f191e810c19729de860ef';
const OFFERING = '507f191e810c19729de860ed';
const SLOT = '507f191e810c19729de860ee';

const response = () => {
  const res = { statusCode: 200, body: null };
  res.status = jest.fn((code) => { res.statusCode = code; return res; });
  res.json = jest.fn((body) => { res.body = body; return res; });
  return res;
};

function term(beforeDeadline = true) {
  return { _id: TERM, name: 'Winter', academicYear: '2026/2027', swapDeadline: new Date('2026-12-31'), isBeforeDeadline: () => beforeDeadline };
}

function group(overrides = {}) {
  return {
    _id: GROUP, name: 'CS Semester 3 B', groupNumber: 2, published: true,
    courses: [{
      offering: {
        _id: OFFERING, published: true, course: { code: 'CSEN 301', name: 'Software Engineering' },
        slots: [{ _id: SLOT, type: 'Lecture', groupNumber: 2, day: 'Sunday', startTime: '08:15', endTime: '09:45', room: 'H3.1', assignedCount: 10, maxCapacity: 20 }],
      },
      slotIds: [SLOT],
    }],
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  Term.findOne.mockReturnValue({ sort: jest.fn().mockResolvedValue(term()) });
  StandardScheduleGroup.find.mockReturnValue({ populate: jest.fn().mockReturnThis(), sort: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue([group()]) });
});

describe('eligible whole-schedule swap groups', () => {
  it('returns a matching published group with its complete schedule', async () => {
    const res = response();
    await controller.eligibleGroups({ user: { major: 'CS', currentSemester: 3, standardScheduleGroup: 'current-group' } }, res);

    expect(res.statusCode).toBe(200);
    expect(res.body.groups).toEqual([expect.objectContaining({
      id: GROUP, groupNumber: 2,
      courses: [expect.objectContaining({ code: 'CSEN 301', schedule: { lecture: [expect.objectContaining({ room: 'H3.1' })], tutorial: [], lab: [] } })],
    })]);
    expect(StandardScheduleGroup.find).toHaveBeenCalledWith(expect.objectContaining({ major: 'CS', semester: 3, published: true }));
  });

  it('does not return a group whose template has a full slot', async () => {
    StandardScheduleGroup.find.mockReturnValue({ populate: jest.fn().mockReturnThis(), sort: jest.fn().mockReturnThis(), lean: jest.fn().mockResolvedValue([group({ courses: [{ offering: { ...group().courses[0].offering, slots: [{ _id: SLOT, type: 'Lecture', groupNumber: 2, day: 'Sunday', startTime: '08:15', endTime: '09:45', room: 'H3.1', assignedCount: 20, maxCapacity: 20 }] }, slotIds: [SLOT] }] })]) });
    const res = response();
    await controller.eligibleGroups({ user: { major: 'CS', currentSemester: 3 } }, res);
    expect(res.body.groups).toEqual([]);
  });

  it('blocks viewing after the whole-schedule swap deadline', async () => {
    Term.findOne.mockReturnValue({ sort: jest.fn().mockResolvedValue(term(false)) });
    const res = response();
    await controller.eligibleGroups({ user: { major: 'CS', currentSemester: 3 } }, res);
    expect(res.statusCode).toBe(403);
    expect(StandardScheduleGroup.find).not.toHaveBeenCalled();
  });
});
