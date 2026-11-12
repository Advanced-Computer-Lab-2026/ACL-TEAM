const request = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const Term = require('../src/models/Term');
const CourseRegistration = require('../src/models/CourseRegistration');
const app = require('../src/app');
const ROLES = require('../src/constants/roles');

jest.mock('../src/models/User', () => ({ findById: jest.fn(), findOne: jest.fn() }));
jest.mock('../src/models/Term', () => ({ findOne: jest.fn() }));
jest.mock('../src/models/CourseRegistration', () => ({ find: jest.fn() }));
jest.mock('../src/models/AdvisingScheduleDraft', () => ({ findOne: jest.fn(() => ({ lean: async () => null })) }));

const CALLER = '64b0000000000000000000aa';
const STUDENT = '64b0000000000000000000bb';
const TERM = '64b0000000000000000000cc';
const OTHER = '64b0000000000000000000dd';
const STUDENTS = [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT];
const STAFF = [ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR];
const query = (doc, error) => {
  const q = { select: () => q, populate: () => q, sort: () => q, lean: () => q,
    then: (ok, fail) => (error ? Promise.reject(error) : Promise.resolve(doc)).then(ok, fail) };
  return q;
};

let caller, target, terms, registrations;
function loginAs(role, changes = {}, tokenChanges = {}) {
  caller = { _id: CALLER, fullName: 'Caller', studentId: '64-30001', role,
    isActive: true, enrollmentStatus: 'active', tokenVersion: 0, ...changes };
  return `Bearer ${jwt.sign({ id: CALLER, tokenVersion: 0, ...tokenChanges }, process.env.JWT_SECRET)}`;
}
const get = (path, token) => {
  const req = request(app).get(`/api/schedules/${path}`);
  return token ? req.set('Authorization', token) : req;
};
function registration(changes = {}) {
  return { _id: 'reg1', student: CALLER, term: TERM, status: 'registered',
    assignedSlots: ['lecture', 'tutorial', 'lab'],
    offering: { _id: 'offering1', term: TERM, course: { code: 'CSEN 301', name: 'Software Engineering' },
      slots: [
        { _id: 'lecture', type: 'Lecture', groupNumber: 1, day: 'Saturday', startTime: '08:15', endTime: '09:45', room: 'H3.1' },
        { _id: 'tutorial', type: 'Tutorial', groupNumber: 2, day: 'Monday', startTime: '11:45', endTime: '13:15', room: 'C4.2' },
        { _id: 'lab', type: 'Lab', groupNumber: 3, day: 'Thursday', startTime: '15:45', endTime: '17:15', room: 'Lab5.1' },
        { _id: 'other-group', type: 'Lecture', groupNumber: 99, day: 'Sunday', startTime: '10:00', endTime: '11:30', room: 'Private' },
      ] }, ...changes };
}

beforeEach(() => {
  process.env.JWT_SECRET = 'schedule-test-secret';
  jest.clearAllMocks();
  jest.useFakeTimers({ doNotFake: ['hrtime', 'nextTick', 'performance', 'queueMicrotask', 'setImmediate', 'clearImmediate', 'setInterval', 'clearInterval', 'setTimeout', 'clearTimeout'] });
  jest.setSystemTime(new Date('2026-10-08T12:00:00Z'));
  target = { _id: STUDENT, studentId: '64-20004', fullName: 'Mariam Sherif', role: ROLES.ADVISING_STUDENT,
    email: 'mariam@student.guc.edu.eg', advisor: CALLER, major: 'DMET', faculty: 'MET',
    enrollmentStatus: 'active', password: 'private', tokenVersion: 5, resetOtpHash: 'private' };
  terms = [{ _id: TERM, name: 'Winter', academicYear: '2026/2027', termStart: new Date('2026-09-01'), termEnd: new Date('2027-01-31') }];
  registrations = [registration()];
  User.findById.mockImplementation((id) => query(id === CALLER ? caller : id === STUDENT ? target : null));
  User.findOne.mockImplementation((filter) => query(target && (
    filter.studentId === target.studentId || filter.email === target.email) ? target : null));
  Term.findOne.mockImplementation((filter) => {
    const term = terms.filter((t) => t.termStart <= filter.termStart.$lte && (
      filter.$or ? filter.$or.some((condition) => condition.termEnd.$gte ? t.termEnd >= condition.termEnd.$gte : t.termEnd.getTime() === condition.termEnd.getTime()) : t.termEnd >= filter.termEnd.$gte))
      .sort((a, b) => b.termStart - a.termStart)[0] || null;
    return query(term);
  });
  CourseRegistration.find.mockImplementation((filter) => query(registrations.filter((r) =>
    r.student === String(filter.student) && r.term === String(filter.term) && r.status === filter.status)));
});
afterEach(() => jest.useRealTimers());

describe('requirement 31: authentication and roles', () => {
  it.each(['me', `student/${STUDENT}`])('requires login for %s', async (path) => {
    expect((await get(path)).status).toBe(401);
    expect(CourseRegistration.find).not.toHaveBeenCalled();
  });
  it('rejects invalid and expired tokens', async () => {
    expect((await get('me', 'Bearer invalid')).status).toBe(401);
    const expired = `Bearer ${jwt.sign({ id: CALLER, exp: 1 }, process.env.JWT_SECRET)}`;
    expect((await get('me', expired)).status).toBe(401);
  });
  it.each([{ isActive: false }, { tokenVersion: 1 }])('rejects inactive or revoked sessions: %j', async (changes) => {
    expect((await get('me', loginAs(ROLES.NORMAL_STUDENT, changes))).status).toBe(401);
  });
  it.each(STUDENTS)('%s reads only their own current registrations', async (role) => {
    const res = await get('me', loginAs(role));
    expect(res.status).toBe(200);
    expect(res.body.student.id).toBe(CALLER);
    expect(res.body.courses).toHaveLength(1);
    expect(CourseRegistration.find).toHaveBeenCalledWith({ student: CALLER, term: TERM, status: 'registered' });
  });
  it.each(STAFF)('%s cannot use the self-service student endpoint', async (role) => {
    expect((await get('me', loginAs(role))).status).toBe(403);
  });
  it.each(STUDENTS)('%s cannot request another student by any identifier', async (role) => {
    const token = loginAs(role);
    for (const key of [STUDENT, target.studentId, target.email]) {
      expect((await get(`student/${key}`, token)).status).toBe(403);
    }
    expect(CourseRegistration.find).not.toHaveBeenCalled();
  });
  it.each([ROLES.COORDINATOR, ROLES.ADMINISTRATOR])('%s views both student types using database ID, student ID and email', async (role) => {
    const token = loginAs(role);
    registrations = [registration({ student: STUDENT })];
    for (const studentRole of STUDENTS) {
      target.role = studentRole;
      for (const key of [STUDENT, target.studentId, target.email.toUpperCase()]) {
        const res = await get(`student/${key}`, token);
        expect(res.status).toBe(200);
        expect(res.body.courses).toHaveLength(1);
      }
    }
  });
  it('allows the assigned advisor', async () => {
    registrations = [registration({ student: STUDENT })];
    const res = await get(`student/${STUDENT}`, loginAs(ROLES.ADVISOR));
    expect(res.status).toBe(200);
    expect(res.body.courses).toHaveLength(1);
  });
  it.each([{ advisor: OTHER }, { advisor: null }, { role: ROLES.NORMAL_STUDENT }])('denies advisors outside their advising scope: %j', async (changes) => {
    Object.assign(target, changes);
    expect((await get(`student/${STUDENT}`, loginAs(ROLES.ADVISOR))).status).toBe(404);
    expect(CourseRegistration.find).not.toHaveBeenCalled();
  });
  it.each(['bad-id', '64-123', '123', '64-12345-extra'])('rejects malformed student identifier %s', async (key) => {
    expect((await get(`student/${key}`, loginAs(ROLES.COORDINATOR))).status).toBe(400);
  });
  it('returns 404 for unknown students and nonstudents', async () => {
    const token = loginAs(ROLES.ADMINISTRATOR);
    expect((await get(`student/${OTHER}`, token)).status).toBe(404);
    target.role = ROLES.COORDINATOR;
    expect((await get(`student/${STUDENT}`, token)).status).toBe(404);
  });
  it('allows staff to inspect an inactive student account', async () => {
    target.isActive = false;
    expect((await get(`student/${STUDENT}`, loginAs(ROLES.COORDINATOR))).status).toBe(200);
  });
  it('accepts a trimmed student identifier', async () => {
    expect((await get('student/%2064-20004%20', loginAs(ROLES.ADMINISTRATOR))).status).toBe(200);
  });
  it('never exposes passwords, tokens, email or advisor history', async () => {
    const res = await get(`student/${STUDENT}`, loginAs(ROLES.ADMINISTRATOR));
    for (const key of ['password', 'tokenVersion', 'resetOtpHash', 'email', 'advisor', 'advisorHistory']) {
      expect(res.body.student).not.toHaveProperty(key);
    }
  });
});

describe('requirement 31: schedule data and current term', () => {
  it('includes course code/name and only assigned lecture, tutorial and lab times/locations', async () => {
    const res = await get('me', loginAs(ROLES.NORMAL_STUDENT));
    expect(res.body.term).toMatchObject({ id: TERM, name: 'Winter', academicYear: '2026/2027' });
    expect(res.body.courses[0]).toMatchObject({ code: 'CSEN 301', name: 'Software Engineering', schedule: {
      lecture: [{ groupNumber: 1, day: 'Saturday', startTime: '08:15', endTime: '09:45', room: 'H3.1' }],
      tutorial: [{ groupNumber: 2, day: 'Monday', startTime: '11:45', endTime: '13:15', room: 'C4.2' }],
      lab: [{ groupNumber: 3, day: 'Thursday', startTime: '15:45', endTime: '17:15', room: 'Lab5.1' }],
    } });
    expect(JSON.stringify(res.body)).not.toContain('Private');
  });
  it('excludes dropped courses, other students, past and future registrations', async () => {
    registrations.push(registration({ status: 'dropped' }), registration({ student: OTHER }), registration({ term: 'past' }), registration({ term: 'future' }));
    expect((await get('me', loginAs(ROLES.NORMAL_STUDENT))).body.courses).toHaveLength(1);
  });
  it('excludes inconsistent registrations pointing to an offering from another term', async () => {
    registrations.push(registration({ offering: { ...registrations[0].offering, term: OTHER } }));
    expect((await get('me', loginAs(ROLES.NORMAL_STUDENT))).body.courses).toHaveLength(1);
  });
  it('does not let query parameters select another student or term', async () => {
    const res = await get(`me?student=${OTHER}&term=old`, loginAs(ROLES.NORMAL_STUDENT));
    expect(res.body.student.id).toBe(CALLER);
    expect(res.body.term.id).toBe(TERM);
  });
  it.each([{ docs: [] }, { docs: [{ _id: OTHER, termStart: new Date('2025-01-01'), termEnd: new Date('2025-06-01') }] }, { docs: [{ _id: OTHER, termStart: new Date('2027-02-01'), termEnd: new Date('2027-06-01') }] }])('returns an empty schedule when no term is current: %j', async ({ docs: termDocs }) => {
    terms = termDocs;
    const res = await get('me', loginAs(ROLES.NORMAL_STUDENT));
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ term: null, courses: [] });
    expect(CourseRegistration.find).not.toHaveBeenCalled();
  });
  it('handles an empty registration list', async () => {
    registrations = [];
    expect((await get('me', loginAs(ROLES.ADVISING_STUDENT))).body.courses).toEqual([]);
  });
  it('keeps the term active throughout a date-only final day', async () => {
    terms[0].termEnd = new Date('2026-10-08');
    expect((await get('me', loginAs(ROLES.NORMAL_STUDENT))).body.term?.id).toBe(TERM);
  });
  it('ends a date-only term the following day', async () => {
    terms[0].termEnd = new Date('2026-10-07');
    expect((await get('me', loginAs(ROLES.NORMAL_STUDENT))).body.term).toBeNull();
  });
  it('honors a precise end timestamp', async () => {
    terms[0].termEnd = new Date('2026-10-08T11:59:00Z');
    expect((await get('me', loginAs(ROLES.NORMAL_STUDENT))).body.term).toBeNull();
  });
  it('includes the exact term start and end instants', async () => {
    const token = loginAs(ROLES.NORMAL_STUDENT);
    terms[0].termStart = new Date('2026-10-08T12:00:00Z');
    terms[0].termEnd = new Date('2026-10-08T12:00:00Z');
    expect((await get('me', token)).body.term?.id).toBe(TERM);
  });
  it('selects the latest starting current term when calendars overlap', async () => {
    terms.push({ ...terms[0], _id: OTHER, termStart: new Date('2026-10-01') });
    expect((await get('me', loginAs(ROLES.NORMAL_STUDENT))).body.term.id).toBe(OTHER);
  });
  it('skips deleted offerings and courses without crashing', async () => {
    registrations.push(registration({ offering: null }), registration({ offering: { course: null } }));
    expect((await get('me', loginAs(ROLES.NORMAL_STUDENT))).body.courses).toHaveLength(1);
  });
  it('ignores missing assignments, stale slot IDs and unrecognized session types', async () => {
    registrations[0].assignedSlots = ['deleted', 'invalid'];
    registrations[0].offering.slots.push({ _id: 'invalid', type: 'Unknown' });
    expect((await get('me', loginAs(ROLES.NORMAL_STUDENT))).body.courses[0].schedule).toEqual({ lecture: [], tutorial: [], lab: [] });
    delete registrations[0].assignedSlots;
    expect((await get('me', loginAs(ROLES.NORMAL_STUDENT))).status).toBe(200);
  });
  it('sorts courses by code and preserves multiple assigned sessions', async () => {
    registrations.push(registration({ _id: 'reg2', offering: { ...registrations[0].offering, course: { code: 'AAA 101', name: 'Another course' } } }));
    registrations[0].assignedSlots.push('other-group');
    const res = await get('me', loginAs(ROLES.NORMAL_STUDENT));
    expect(res.body.courses.map((course) => course.code)).toEqual(['AAA 101', 'CSEN 301']);
    expect(res.body.courses[1].schedule.lecture).toHaveLength(2);
  });
  it.each(['me', `student/${STUDENT}`])('returns a controlled 500 for a term database failure on %s', async (path) => {
    Term.findOne.mockImplementation(() => query(null, new Error('database unavailable')));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect((await get(path, loginAs(path === 'me' ? ROLES.NORMAL_STUDENT : ROLES.ADMINISTRATOR))).status).toBe(500);
    log.mockRestore();
  });
  it('returns a controlled 500 for a registration database failure', async () => {
    CourseRegistration.find.mockImplementation(() => query(null, new Error('database unavailable')));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect((await get('me', loginAs(ROLES.NORMAL_STUDENT))).status).toBe(500);
    log.mockRestore();
  });
  it('returns a controlled 500 for a student lookup database failure', async () => {
    const token = loginAs(ROLES.ADMINISTRATOR);
    User.findOne.mockImplementation(() => query(null, new Error('database unavailable')));
    const log = jest.spyOn(console, 'error').mockImplementation(() => {});
    expect((await get('student/64-20004', token)).status).toBe(500);
    log.mockRestore();
  });
});
