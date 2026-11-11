const { DateTime } = require('luxon');
const Term = require('../src/models/Term');
const CourseRegistration = require('../src/models/CourseRegistration');
const AdvisingScheduleDraft = require('../src/models/AdvisingScheduleDraft');
const { buildScheduleEvents, loadProcessedSchedule } = require('../src/services/calendarScheduleService');

jest.mock('../src/models/Term', () => ({ findOne: jest.fn() }));
jest.mock('../src/models/CourseRegistration', () => ({ find: jest.fn() }));
jest.mock('../src/models/AdvisingScheduleDraft', () => ({ findOne: jest.fn() }));

const term = { _id: 'term1', name: 'Winter', academicYear: '2026/2027',
  teachingStart: new Date('2026-10-01'), teachingEnd: new Date('2027-01-31') };
const registration = () => ({ assignedSlots: ['slot1'], offering: {
  _id: 'offering1', term: 'term1', course: { code: 'CSEN 701', name: 'Embedded Systems' },
  instructors: ['Dr. Instructor', 'TA Instructor'],
  slots: [{ _id: 'slot1', type: 'Lecture', groupNumber: 1, day: 'Saturday',
    startTime: '08:15', endTime: '09:45', room: 'C7.101' },
  { _id: 'unassigned', type: 'Lecture', day: 'Sunday', startTime: '12:00', endTime: '13:00' }],
} });

test('exports only assigned slots with course, type, time, room and instructors', () => {
  const events = buildScheduleEvents('student1', term, [registration()]);
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({ summary: 'CSEN 701 - Embedded Systems (Lecture)', location: 'C7.101',
    start: { dateTime: '2026-10-03T08:15:00+03:00', timeZone: 'Africa/Cairo' },
    end: { dateTime: '2026-10-03T09:45:00+03:00', timeZone: 'Africa/Cairo' } });
  expect(events[0].description).toContain('Instructor(s): Dr. Instructor, TA Instructor');
  expect(events[0].description).toContain('Saturday 08:15-09:45 (Africa/Cairo)');
  expect(events[0].id).toMatch(/^[0-9a-f]{64}$/);
});

test('recurrence spans the inclusive teaching end and retains local time over Cairo DST', () => {
  const [event] = buildScheduleEvents('student1', term, [registration()]);
  expect(event.recurrence).toEqual(['RRULE:FREQ=WEEKLY;UNTIL=20270131T215959Z']);
  const first = DateTime.fromISO(event.start.dateTime, { zone: event.start.timeZone });
  const winter = first.plus({ weeks: 5 });
  expect(first.offset).toBe(180);
  expect(winter.offset).toBe(120);
  expect(winter.hour).toBe(8);
  expect(winter.minute).toBe(15);
});

test('starts a session on the teaching start itself when its weekday matches', () => {
  const reg = registration();
  reg.offering.slots[0].day = 'Thursday';
  expect(buildScheduleEvents('student1', term, [reg])[0].start.dateTime).toContain('2026-10-01T08:15');
});

test('omits weekday series with no occurrence during a short teaching period', () => {
  expect(buildScheduleEvents('student1', { ...term, teachingEnd: '2026-10-02' }, [registration()])).toEqual([]);
});

test('handles missing optional room and instructor data', () => {
  const reg = registration();
  reg.offering.instructors = [];
  delete reg.offering.slots[0].room;
  const [event] = buildScheduleEvents('student1', term, [reg]);
  expect(event.location).toBe('');
  expect(event.description).not.toContain('undefined');
  expect(event.description).not.toContain('Instructor(s)');
});

test('IDs remain stable through room and time updates, and differ by student and term', () => {
  const reg = registration();
  const [first] = buildScheduleEvents('student1', term, [reg]);
  reg.offering.slots[0].room = 'new room';
  reg.offering.slots[0].startTime = '08:30';
  expect(buildScheduleEvents('student1', term, [reg])[0].id).toBe(first.id);
  expect(buildScheduleEvents('student2', term, [reg])[0].id).not.toBe(first.id);
  reg.offering.term = 'term2';
  expect(buildScheduleEvents('student1', { ...term, _id: 'term2' }, [reg])[0].id).not.toBe(first.id);
});

test.each([
  (reg) => { reg.offering = null; },
  (reg) => { reg.offering.term = 'wrong-term'; },
  (reg) => { reg.assignedSlots = []; },
  (reg) => { reg.assignedSlots = ['missing-slot']; },
  (reg) => { reg.offering.slots[0].day = 'Friday'; },
  (reg) => { reg.offering.slots[0].startTime = '25:00'; },
  (reg) => { reg.offering.slots[0].endTime = '08:00'; },
])('rejects incomplete or invalid assignments instead of exporting a partial schedule (%#)', (change) => {
  const reg = registration(); change(reg);
  expect(() => buildScheduleEvents('student1', term, [reg])).toThrow();
});

test.each([null, 'invalid-date', '2027-03-01'])('rejects missing, invalid, or reversed teaching dates (%#)', (start) => {
  expect(() => buildScheduleEvents('student1', { ...term, teachingStart: start }, [])).toThrow();
});

test('an empty processed registration list produces zero desired events for cleanup', () => {
  expect(buildScheduleEvents('student1', term, [])).toEqual([]);
});

test('loads only the signed-in student active registrations for the current term', async () => {
  Term.findOne.mockReturnValue({ sort: jest.fn().mockReturnValue({ lean: async () => term }) });
  CourseRegistration.find.mockReturnValue({ populate: jest.fn().mockReturnValue({ lean: async () => [registration()] }) });
  const schedule = await loadProcessedSchedule({ _id: 'student1', scheduleStatus: 'Processed' });
  expect(schedule.events).toHaveLength(1);
  expect(CourseRegistration.find).toHaveBeenCalledWith({ student: 'student1', term: 'term1', status: 'registered', academicResult: null });
});

test('requires explicit processed status before reading a schedule', async () => {
  Term.findOne.mockClear();
  await expect(loadProcessedSchedule({ _id: 'student1', scheduleStatus: 'Open draft' })).rejects.toMatchObject({ status: 409 });
  expect(Term.findOne).not.toHaveBeenCalled();
});

test('rejects a missing current term', async () => {
  Term.findOne.mockReturnValue({ sort: jest.fn().mockReturnValue({ lean: async () => null }) });
  await expect(loadProcessedSchedule({ _id: 'student1', scheduleStatus: 'Processed' })).rejects.toMatchObject({ status: 409 });
});

test('a reopened advising draft overrides a stale processed user status', async () => {
  AdvisingScheduleDraft.findOne.mockReturnValue({ lean: async () => ({ status: 'Reopened' }) });
  await expect(loadProcessedSchedule({ _id: 'student1', role: 'Advising Student', scheduleStatus: 'Processed' }))
    .rejects.toMatchObject({ status: 409 });
});

test('a processed advising draft allows its assigned current-term sessions', async () => {
  AdvisingScheduleDraft.findOne.mockReturnValue({ lean: async () => ({ status: 'Processed' }) });
  Term.findOne.mockReturnValue({ sort: () => ({ lean: async () => term }) });
  CourseRegistration.find.mockReturnValue({ populate: () => ({ lean: async () => [registration()] }) });
  expect((await loadProcessedSchedule({ _id: 'student1', role: 'Advising Student', scheduleStatus: 'Open draft' })).events).toHaveLength(1);
});
