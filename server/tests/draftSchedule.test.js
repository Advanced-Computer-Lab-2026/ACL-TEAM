const request = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const Course = require('../src/models/Course');
const Term = require('../src/models/Term');
const CourseOffering = require('../src/models/CourseOffering');
const CourseRegistration = require('../src/models/CourseRegistration');
const MandatoryCourseRemovalRequest = require('../src/models/MandatoryCourseRemovalRequest');
const AdvisingScheduleDraft = require('../src/models/AdvisingScheduleDraft');
const app = require('../src/app');
const ROLES = require('../src/constants/roles');
const {
  pickAdvisingTerm, eligibleOtherCourses, creditHourSummary,
} = require('../src/utils/draftScheduleRules');

jest.mock('../src/models/User', () => ({ findById: jest.fn() }));
jest.mock('../src/models/Course', () => ({ find: jest.fn() }));
jest.mock('../src/models/Term', () => ({ find: jest.fn() }));
jest.mock('../src/models/CourseOffering', () => ({ find: jest.fn() }));
jest.mock('../src/models/CourseRegistration', () => ({ find: jest.fn() }));
jest.mock('../src/models/MandatoryCourseRemovalRequest', () => ({ find: jest.fn() }));
jest.mock('../src/models/AdvisingScheduleDraft', () => ({ findOne: jest.fn() }));
jest.mock('../src/models/SlotChangeRequest', () => ({ find: jest.fn(() => ({ select: () => ({ lean: async () => [] }) })) }));
jest.mock('../src/models/ExtraHoursRequest', () => ({ find: jest.fn(() => ({ lean: async () => [] })) }));

// Reqs 63, 70, 71 - selecting mandatory courses and adding eligible courses to a draft schedule.

const COORD_ID = '507f1f77bcf86cd799439011';
const ADVISOR_ID = '507f191e810c19729de860ea';
const OTHER_ADVISOR_ID = '507f191e810c19729de860ef';
const STUDENT_ID = '507f191e810c19729de860eb';
const TERM_ID = '507f191e810c19729de860ec';

const coordinator = { _id: COORD_ID, fullName: 'Coordinator User', role: ROLES.COORDINATOR, isActive: true, tokenVersion: 0 };
const advisor = { _id: ADVISOR_ID, role: ROLES.ADVISOR, isActive: true, tokenVersion: 0 };
const otherAdvisor = { _id: OTHER_ADVISOR_ID, role: ROLES.ADVISOR, isActive: true, tokenVersion: 0 };
// Semester 5 => 30 hours; GPA 3.5 is not probation (probation starts at 3.7).
const student = {
  _id: STUDENT_ID, studentId: '64-12345', fullName: 'Test Student', role: ROLES.ADVISING_STUDENT,
  advisor: ADVISOR_ID, faculty: 'MET', major: 'CS', currentSemester: 5, gpa: 3.5,
};
const term = {
  _id: TERM_ID, name: 'Winter', academicYear: '2027/2028',
  termStart: new Date('2027-09-01'), termEnd: new Date('2028-01-15'), advisingDeadline: new Date('2099-08-01'),
};
const pastTerm = { _id: 'past', name: 'Spring', academicYear: '2025/2026', termStart: new Date('2026-02-01'), termEnd: new Date('2026-06-01') };

const course = (code, creditHours, extra = {}) => ({
  _id: `id-${code}`, code, name: `Course ${code}`, type: 'core', creditHours,
  recommendedSemester: 3, offeringSeason: ['Winter'], prerequisites: [], ...extra,
});
const courses = [
  course('CSEN 301', 8),                                          // failed => mandatory
  course('CSEN 302', 6),                                          // unattended => mandatory
  course('CSEN 303', 4),                                          // eligible
  course('HUMA 301', 2, { type: 'huma' }),                        // eligible
  course('CSEN 304', 4, { prerequisites: ['CSEN 999'] }),         // unmet prerequisite
  course('CSEN 305', 4, { offeringSeason: ['Spring'] }),          // wrong season
  course('CSEN 306', 4, { recommendedSemester: 7 }),              // beyond semester progression
  course('CSEN 101', 4, { recommendedSemester: 1 }),              // already passed
  course('CSEN 307', 20),                                         // eligible, too many hours
];
const reg = (code, academicResult) => ({
  status: 'registered', academicResult,
  offering: { course: courses.find((c) => c.code === code) },
  term: pastTerm,
});
const registrations = [reg('CSEN 301', 'failed'), reg('CSEN 302', 'unattended'), reg('CSEN 101', 'passed')];
const offerings = courses
  .filter((c) => c.code !== 'CSEN 305')
  .map((c) => ({ _id: `off-${c.code}`, course: c._id, published: true, eligibleGroups: [] }));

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

let draft;
function makeDraft(values = {}) {
  draft = {
    status: 'Draft', term: null, mandatorySelectedAt: null, approvedExtraHours: 0, bachelorProject: null, courses: [], ...values,
  };
  draft.save = jest.fn(async () => draft);
  draft.toObject = () => ({ ...draft });
  return draft;
}

const auth = (id) => ({ Authorization: `Bearer ${jwt.sign({ id }, process.env.JWT_SECRET)}` });
const url = (path = '') => `/api/students/${STUDENT_ID}/draft-schedule${path}`;

beforeEach(() => {
  process.env.JWT_SECRET = 'draft-schedule-test-secret';
  jest.clearAllMocks();
  const users = { [COORD_ID]: coordinator, [ADVISOR_ID]: advisor, [OTHER_ADVISOR_ID]: otherAdvisor, [STUDENT_ID]: student };
  User.findById.mockImplementation((id) => query(users[String(id)] || null));
  Term.find.mockReturnValue(query([pastTerm, term]));
  Course.find.mockReturnValue(query(courses));
  CourseRegistration.find.mockReturnValue(query(registrations));
  MandatoryCourseRemovalRequest.find.mockReturnValue(query([]));
  CourseOffering.find.mockReturnValue(query(offerings));
  makeDraft();
  AdvisingScheduleDraft.findOne.mockImplementation(() => {
    const result = Promise.resolve(draft);
    result.lean = () => Promise.resolve(draft && draft.toObject());
    return result;
  });
});

describe('draft schedule rules', () => {
  it('advises for the term whose advising deadline comes next', () => {
    expect(pickAdvisingTerm([pastTerm, term], new Date('2027-01-01'))).toBe(term);
  });

  it('lists only completed-free, prerequisite-met, in-season courses within the student semester', () => {
    const offeringByCourse = new Map(offerings.map((o) => [String(o.course), o]));
    const eligible = eligibleOtherCourses({
      student, courses, registrations, term, offeringByCourse, mandatoryCodes: new Set(['CSEN 301', 'CSEN 302']),
    });
    expect(eligible.map((c) => c.code)).toEqual(['CSEN 303', 'CSEN 307', 'HUMA 301']);
  });

  it('counts mandatory hours first and reports extra and remaining hours', () => {
    const summary = creditHourSummary(
      [{ creditHours: 8, mandatory: true }, { creditHours: 26, mandatory: false }], 30, 4
    );
    expect(summary).toMatchObject({ limit: 34, mandatoryHours: 8, selected: 34, extraHoursUsed: 4, remaining: 0 });
  });
});

describe('GET /api/students/:id/draft-schedule (req 70)', () => {
  it('shows mandatory courses, eligible courses and credit hours for the advising term', async () => {
    const res = await request(app).get(url()).set(auth(COORD_ID));
    expect(res.status).toBe(200);
    expect(res.body.term).toMatchObject({ name: 'Winter', academicYear: '2027/2028' });
    expect(res.body.mandatoryCourses.map((c) => [c.code, c.status, c.offeredInTerm]))
      .toEqual([['CSEN 301', 'failed', true], ['CSEN 302', 'unattended', true]]);
    expect(res.body.eligibleCourses.map((c) => c.code)).toEqual(['CSEN 303', 'CSEN 307', 'HUMA 301']);
    expect(res.body.hours).toMatchObject({ allowance: 30, selected: 0, remaining: 30 });
  });

  it('hides students of other advisors from an advisor', async () => {
    const res = await request(app).get(url()).set(auth(OTHER_ADVISOR_ID));
    expect(res.status).toBe(404);
  });
});

describe('PUT /api/students/:id/draft-schedule/mandatory-courses (req 63)', () => {
  it('saves the selected mandatory courses and locks the draft to the term', async () => {
    const res = await request(app).put(url('/mandatory-courses')).set(auth(ADVISOR_ID))
      .send({ courseCodes: ['CSEN 301', 'CSEN 302'] });
    expect(res.status).toBe(200);
    expect(draft.courses.map((c) => [c.courseCode, c.mandatory])).toEqual([['CSEN 301', true], ['CSEN 302', true]]);
    expect(draft.term).toBe(TERM_ID);
    expect(draft.mandatorySelectedAt).toBeInstanceOf(Date);
    expect(res.body.hours).toMatchObject({ mandatoryHours: 14, remaining: 16 });
  });

  it('refuses a course that is not mandatory for the student', async () => {
    const res = await request(app).put(url('/mandatory-courses')).set(auth(ADVISOR_ID))
      .send({ courseCodes: ['CSEN 303'] });
    expect(res.status).toBe(400);
    expect(draft.save).not.toHaveBeenCalled();
  });

  it('requires an open draft', async () => {
    draft = null;
    const res = await request(app).put(url('/mandatory-courses')).set(auth(ADVISOR_ID)).send({ courseCodes: [] });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/open a draft/i);
  });

  it('refuses mandatory courses that exceed the allowance without approved extra hours', async () => {
    student.currentSemester = 8; // 24 hours
    Course.find.mockReturnValue(query(courses.map((c) => (c.code === 'CSEN 301' ? { ...c, creditHours: 20 } : c))));
    try {
      const res = await request(app).put(url('/mandatory-courses')).set(auth(ADVISOR_ID))
        .send({ courseCodes: ['CSEN 301', 'CSEN 302'] });
      expect(res.status).toBe(409);
      expect(res.body.message).toMatch(/extra hours/i);
    } finally {
      student.currentSemester = 5;
    }
  });
});

describe('POST /api/students/:id/draft-schedule/courses (req 71)', () => {
  const mandatoryEntry = (code, creditHours) => ({ courseCode: code, courseName: code, category: 'core', creditHours, mandatory: true });

  it('requires the mandatory courses to be selected first', async () => {
    const res = await request(app).post(url('/courses')).set(auth(ADVISOR_ID)).send({ courseCode: 'CSEN 303' });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/mandatory courses first/i);
  });

  it('adds an eligible course and updates the credit hours', async () => {
    makeDraft({ term: TERM_ID, mandatorySelectedAt: new Date(), courses: [mandatoryEntry('CSEN 301', 8)] });
    const res = await request(app).post(url('/courses')).set(auth(COORD_ID)).send({ courseCode: 'CSEN 303' });
    expect(res.status).toBe(201);
    expect(draft.courses.at(-1)).toMatchObject({ courseCode: 'CSEN 303', mandatory: false, creditHours: 4 });
    expect(res.body.hours).toMatchObject({ selected: 12, remaining: 18 });
  });

  it('refuses a course the student is not eligible for', async () => {
    makeDraft({ term: TERM_ID, mandatorySelectedAt: new Date() });
    for (const code of ['CSEN 304', 'CSEN 305', 'CSEN 306', 'CSEN 101']) {
      const res = await request(app).post(url('/courses')).set(auth(COORD_ID)).send({ courseCode: code });
      expect(res.status).toBe(400);
    }
    expect(draft.save).not.toHaveBeenCalled();
  });

  it('refuses a course that does not fit the remaining hours, until extra hours are approved', async () => {
    makeDraft({ term: TERM_ID, mandatorySelectedAt: new Date(), courses: [mandatoryEntry('CSEN 301', 8), mandatoryEntry('CSEN 302', 6)] });
    let res = await request(app).post(url('/courses')).set(auth(COORD_ID)).send({ courseCode: 'CSEN 307' });
    expect(res.status).toBe(409);
    expect(res.body.message).toMatch(/only 16 credit hours remain/);

    makeDraft({ ...draft, approvedExtraHours: 4 });
    res = await request(app).post(url('/courses')).set(auth(COORD_ID)).send({ courseCode: 'CSEN 307' });
    expect(res.status).toBe(201);
    expect(res.body.hours).toMatchObject({ selected: 34, extraHoursUsed: 4, remaining: 0 });
  });

  it('refuses adding a mandatory course through the other-courses list', async () => {
    makeDraft({ term: TERM_ID, mandatorySelectedAt: new Date() });
    const res = await request(app).post(url('/courses')).set(auth(COORD_ID)).send({ courseCode: 'CSEN 302' });
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/mandatory course/);
  });

  it('cannot change a processed schedule', async () => {
    makeDraft({ status: 'Processed', mandatorySelectedAt: new Date() });
    const res = await request(app).post(url('/courses')).set(auth(COORD_ID)).send({ courseCode: 'CSEN 303' });
    expect(res.status).toBe(409);
  });
});

describe('DELETE /api/students/:id/draft-schedule/courses/:code (req 72)', () => {
  const entry = (code, creditHours, mandatory) => ({ courseCode: code, courseName: `Course ${code}`, category: 'core', creditHours, mandatory });
  const del = (code, id = COORD_ID) => request(app).delete(url(`/courses/${encodeURIComponent(code)}`)).set(auth(id));

  beforeEach(() => {
    makeDraft({ term: TERM_ID, mandatorySelectedAt: new Date(), courses: [entry('CSEN 301', 8, true), entry('CSEN 303', 4, false)] });
  });

  it('removes a chosen course, frees its hours and lists it as eligible again', async () => {
    const res = await del('CSEN 303', ADVISOR_ID);
    expect(res.status).toBe(200);
    expect(draft.courses.map((c) => c.courseCode)).toEqual(['CSEN 301']);
    expect(res.body.hours).toMatchObject({ selected: 8, remaining: 22 });
    expect(res.body.eligibleCourses.find((c) => c.code === 'CSEN 303')).toMatchObject({ inDraft: false });
  });

  it('keeps mandatory courses', async () => {
    const res = await del('CSEN 301');
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/mandatory/);
    expect(draft.save).not.toHaveBeenCalled();
  });

  it('reports a course that is not in the draft', async () => {
    expect((await del('CSEN 307')).status).toBe(404);
  });

  it("cannot change a processed schedule or another advisor's student", async () => {
    expect((await del('CSEN 303', OTHER_ADVISOR_ID)).status).toBe(404);
    makeDraft({ status: 'Processed', courses: [entry('CSEN 303', 4, false)] });
    expect((await del('CSEN 303')).status).toBe(409);
  });
});

describe('schedule preview', () => {
  it('returns the term slots of every draft course', async () => {
    const slot = (type, groupNumber, day) => ({ _id: `s-${type}-${groupNumber}`, type, groupNumber, day, startTime: '08:15', endTime: '09:45', room: 'H1', maxCapacity: 30, assignedCount: 12 });
    CourseOffering.find.mockReturnValue(query(offerings.map((o) => (o.course === 'id-CSEN 301'
      ? { ...o, slots: [slot('Lecture', 1, 'Sunday'), slot('Lecture', 2, 'Monday')] } : o))));
    makeDraft({ term: TERM_ID, mandatorySelectedAt: new Date(), courses: [{ courseCode: 'CSEN 301', courseName: 'x', category: 'core', creditHours: 8, mandatory: true }] });
    const res = await request(app).get(url()).set(auth(COORD_ID));
    expect(res.body.draft.courses[0].slots).toEqual([
      expect.objectContaining({ type: 'Lecture', groupNumber: 1, day: 'Sunday', room: 'H1', remainingCapacity: 18 }),
      expect.objectContaining({ type: 'Lecture', groupNumber: 2, day: 'Monday' }),
    ]);
  });
});

describe('credit hours while building (req 73)', () => {
  it('reports selected, allowed, extra and remaining hours', async () => {
    makeDraft({
      term: TERM_ID, mandatorySelectedAt: new Date(), approvedExtraHours: 6,
      courses: [{ courseCode: 'CSEN 301', courseName: 'x', category: 'core', creditHours: 8, mandatory: true },
        { courseCode: 'CSEN 307', courseName: 'y', category: 'core', creditHours: 26, mandatory: false }],
    });
    const res = await request(app).get(url()).set(auth(COORD_ID));
    expect(res.body.hours).toMatchObject({
      allowance: 30, approvedExtraHours: 6, limit: 36, selected: 34, mandatoryHours: 8, extraHoursUsed: 4, remaining: 2,
    });
  });

  it('ignores extra hours for a student on probation', async () => {
    student.gpa = 3.8; // probation: 30 * 0.75 = 22.5, rounded up to 23
    try {
      makeDraft({ approvedExtraHours: 6 });
      const res = await request(app).get(url()).set(auth(COORD_ID));
      expect(res.body.hours).toMatchObject({ allowance: 23, approvedExtraHours: 0, limit: 23, onProbation: true });
    } finally {
      student.gpa = 3.5;
    }
  });
});

describe('PUT /api/students/:id/draft-schedule/save (req 74)', () => {
  it('saves an incomplete draft with a note and lists what is still missing', async () => {
    const res = await request(app).put(url('/save')).set(auth(COORD_ID)).send({ note: '  Waiting for the student to confirm electives  ' });
    expect(res.status).toBe(200);
    expect(draft.save).toHaveBeenCalled();
    expect(draft).toMatchObject({ note: 'Waiting for the student to confirm electives', savedByName: 'Coordinator User', status: 'Draft' });
    expect(draft.savedAt).toBeInstanceOf(Date);
    expect(res.body.draft).toMatchObject({ note: 'Waiting for the student to confirm electives', savedBy: 'Coordinator User' });
    expect(res.body.draft.outstanding).toEqual(['Select the mandatory courses', 'Add courses to the schedule']);
    expect(res.body.message).toMatch(/continue editing it later/);
  });

  it('shows the saved draft when it is opened again', async () => {
    makeDraft({
      term: TERM_ID, mandatorySelectedAt: new Date(), note: 'Half done', savedAt: new Date('2026-11-01'), savedByName: 'Coordinator User',
      courses: [{ courseCode: 'CSEN 301', courseName: 'x', category: 'core', creditHours: 8, mandatory: true }],
    });
    const res = await request(app).get(url()).set(auth(ADVISOR_ID));
    expect(res.body.draft).toMatchObject({ note: 'Half done', savedBy: 'Coordinator User', termLocked: true });
    expect(res.body.draft.courses.map((c) => c.courseCode)).toEqual(['CSEN 301']);
    expect(res.body.draft.outstanding).toEqual(['Mandatory courses offered this term but not included: CSEN 302']);
  });

  it('rejects a note that is too long and a processed schedule', async () => {
    expect((await request(app).put(url('/save')).set(auth(COORD_ID)).send({ note: 'x'.repeat(1001) })).status).toBe(400);
    makeDraft({ status: 'Processed' });
    expect((await request(app).put(url('/save')).set(auth(COORD_ID)).send({})).status).toBe(409);
  });
});
