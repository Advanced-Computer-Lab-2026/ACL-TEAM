// API tests for the five smart planning features, with the models mocked (no database):
// 1. Smart draft builder           GET  /api/students/:studentId/draft-schedule/suggestions
// 2. Term demand planner           GET  /api/offerings/demand/term/:termId, POST /api/offerings/:id/slots
// 3. Probation recovery planner    /api/gpa-planner
// 4. Graduation roadmap            /api/graduation-roadmap
// 5. Request turnaround tracker    /api/turnaround
const request = require('supertest');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-smart-planning';

const app = require('../src/app');
const User = require('../src/models/User');
const Course = require('../src/models/Course');
const Term = require('../src/models/Term');
const CourseOffering = require('../src/models/CourseOffering');
const CourseRegistration = require('../src/models/CourseRegistration');
const AdvisingScheduleDraft = require('../src/models/AdvisingScheduleDraft');
const SchedulingPreference = require('../src/models/SchedulingPreference');
const MandatoryCourseRemovalRequest = require('../src/models/MandatoryCourseRemovalRequest');
const SlotChangeRequest = require('../src/models/SlotChangeRequest');
const ExtraHoursRequest = require('../src/models/ExtraHoursRequest');
const ExitExamRequest = require('../src/models/ExitExamRequest');
const ExitExamDecision = require('../src/models/ExitExamDecision');
const GraduationPlan = require('../src/models/GraduationPlan');
const FinancialReversalRequest = require('../src/models/FinancialReversalRequest');
const WorkflowAction = require('../src/models/WorkflowAction');
const Notification = require('../src/models/Notification');
const GpaPlan = require('../src/models/GpaPlan');
const ROLES = require('../src/constants/roles');
const { NOTIFICATION_CATEGORIES, isCategoryAllowedForRole } = require('../src/constants/notifications');

const oid = () => String(new mongoose.Types.ObjectId());
const ADMIN_ID = oid(); const COORD_ID = oid(); const ADVISOR_ID = oid(); const OTHER_ADVISOR_ID = oid();
const ADVISING_ID = oid(); const NORMAL_ID = oid(); const TERM_ID = oid();

// A Mongoose-like query: chainable, awaitable, and with lean().
const query = (result) => {
  const q = {
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
    lean: jest.fn(() => Promise.resolve(result)),
  };
  for (const method of ['select', 'populate', 'sort', 'limit', 'session']) q[method] = jest.fn(() => q);
  return q;
};

const users = {
  [ADMIN_ID]: { _id: ADMIN_ID, fullName: 'Admin User', role: ROLES.ADMINISTRATOR, isActive: true, tokenVersion: 0 },
  [COORD_ID]: { _id: COORD_ID, fullName: 'Coordinator User', role: ROLES.COORDINATOR, isActive: true, tokenVersion: 0 },
  [ADVISOR_ID]: { _id: ADVISOR_ID, fullName: 'Dr. Laila Mansour', role: ROLES.ADVISOR, isActive: true, tokenVersion: 0 },
  [OTHER_ADVISOR_ID]: { _id: OTHER_ADVISOR_ID, fullName: 'Dr. Other', role: ROLES.ADVISOR, isActive: true, tokenVersion: 0 },
  [ADVISING_ID]: { _id: ADVISING_ID, fullName: 'Omar Hassan', studentId: '64-20001', email: 'omar@student.guc.edu.eg',
    role: ROLES.ADVISING_STUDENT, faculty: 'MET', major: 'CS', currentSemester: 5, gpa: 3.5, academicStanding: 'Good Academic Standing',
    advisor: ADVISOR_ID, isActive: true, tokenVersion: 0 },
  [NORMAL_ID]: { _id: NORMAL_ID, fullName: 'Rana Khaled', studentId: '64-30001', email: 'rana@student.guc.edu.eg',
    role: ROLES.NORMAL_STUDENT, faculty: 'MET', major: 'CS', currentSemester: 5, gpa: 2.1, academicStanding: 'Good Academic Standing',
    isActive: true, tokenVersion: 0 },
};
const as = (id) => `Bearer ${jwt.sign({ id }, process.env.JWT_SECRET)}`;

const term = { _id: TERM_ID, name: 'Winter', academicYear: '2026/2027', termStart: new Date('2026-09-01'),
  termEnd: new Date('2027-01-31'), advisingDeadline: new Date('2099-01-01') };
const course = (code, over = {}) => ({ _id: oid(), code, name: `${code} name`, type: 'core', faculty: 'MET', majors: ['CS'], creditHours: 4,
  lectureHours: 2, tutorialHours: 2, labHours: 0, recommendedSemester: 5, offeringSeason: ['Winter'], prerequisites: [], ...over });
const slot = (type, groupNumber, day, startTime, endTime, over = {}) => ({ _id: oid(), type, groupNumber, day, startTime, endTime,
  room: `R${groupNumber}${type[0]}`, maxCapacity: 30, assignedCount: 0, ...over });

beforeEach(() => {
  jest.restoreAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  jest.spyOn(User, 'findById').mockImplementation((id) => query(users[String(id)] || null));
});

describe('1. Smart draft builder', () => {
  const c1 = course('CSEN 501');
  const c2 = course('CSEN 503');
  const offerings = [
    { _id: oid(), course: c1._id, published: true, slots: [
      slot('Lecture', 1, 'Saturday', '08:15', '09:45'), slot('Lecture', 2, 'Monday', '08:15', '09:45'),
      slot('Tutorial', 1, 'Saturday', '10:00', '11:30'), slot('Tutorial', 2, 'Tuesday', '10:00', '11:30'),
    ] },
    { _id: oid(), course: c2._id, published: true, slots: [
      slot('Lecture', 1, 'Saturday', '08:15', '09:45'), slot('Lecture', 2, 'Sunday', '11:45', '13:15'),
      slot('Tutorial', 1, 'Monday', '10:00', '11:30'), slot('Tutorial', 2, 'Sunday', '13:30', '15:00'),
    ] },
  ];
  const draftOf = (over = {}) => ({ _id: oid(), student: ADVISING_ID, advisor: ADVISOR_ID, term: TERM_ID, status: 'Draft', processedAt: null,
    mandatorySelectedAt: new Date(), courses: [
      { course: c1._id, courseCode: c1.code, courseName: c1.name, category: 'core', creditHours: 4, assignedSlots: [] },
      { course: c2._id, courseCode: c2.code, courseName: c2.name, category: 'core', creditHours: 4, assignedSlots: [] },
    ], ...over });
  const mockDraft = (draft, preference = null) => {
    jest.spyOn(AdvisingScheduleDraft, 'findOne').mockImplementation(() => query(draft));
    jest.spyOn(Term, 'find').mockImplementation(() => query([term]));
    jest.spyOn(Course, 'find').mockImplementation(() => query([c1, c2]));
    jest.spyOn(CourseRegistration, 'find').mockImplementation(() => query([]));
    jest.spyOn(MandatoryCourseRemovalRequest, 'find').mockImplementation(() => query([]));
    jest.spyOn(CourseOffering, 'find').mockImplementation(() => query(offerings));
    jest.spyOn(SlotChangeRequest, 'find').mockImplementation(() => query([]));
    jest.spyOn(ExtraHoursRequest, 'find').mockImplementation(() => query([]));
    jest.spyOn(SchedulingPreference, 'findOne').mockImplementation(() => query(preference));
  };
  const url = `/api/students/${ADVISING_ID}/draft-schedule/suggestions`;

  it('gives the advisor three clash-free options scored against the preferences', async () => {
    mockDraft(draftOf(), { items: [{ type: 'dayOff', day: 'Saturday' }, { type: 'preferredDay', day: 'Monday' }], updatedAt: new Date('2026-11-01') });
    const res = await request(app).get(url).set('Authorization', as(ADVISOR_ID));
    expect(res.statusCode).toBe(200);
    expect(res.body.options).toHaveLength(3);
    expect(res.body.totalPreferences).toBe(2);
    expect(res.body.options[0]).toMatchObject({ id: 1, label: 'Option 1', metCount: 2, summary: 'Meets 2 of 2 preferences' });
    expect(res.body.options[0].days).not.toContain('Saturday');
    expect(res.body.options[0].assignments.map((a) => a.courseCode)).toEqual(['CSEN 501', 'CSEN 503']);
    // The slot ids are real slots of the right offering, so PUT .../slots accepts them as they are.
    const valid = new Set(offerings.flatMap((o) => o.slots.map((s) => String(s._id))));
    for (const option of res.body.options) {
      for (const assignment of option.assignments) {
        expect(assignment.slotIds).toHaveLength(2);
        expect(assignment.slotIds.every((id) => valid.has(id))).toBe(true);
      }
    }
    expect(res.body.student).toMatchObject({ studentId: '64-20001', fullName: 'Omar Hassan' });
  });

  it('works for the coordinator and without any preferences', async () => {
    mockDraft(draftOf());
    const res = await request(app).get(url).set('Authorization', as(COORD_ID));
    expect(res.statusCode).toBe(200);
    expect(res.body.options.length).toBeGreaterThan(0);
    expect(res.body.options[0].summary).toBe('No preferences submitted');
    expect(res.body.preferencesUpdatedAt).toBeNull();
  });

  it('does not save anything', async () => {
    mockDraft(draftOf());
    const save = jest.spyOn(CourseOffering, 'updateOne');
    await request(app).get(url).set('Authorization', as(ADVISOR_ID));
    expect(save).not.toHaveBeenCalled();
  });

  it('answers 409 when there is no draft, the draft is locked, or it has no term', async () => {
    mockDraft(null);
    expect((await request(app).get(url).set('Authorization', as(ADVISOR_ID))).statusCode).toBe(409);
    mockDraft(draftOf({ status: 'Processed', processedAt: new Date() }));
    const locked = await request(app).get(url).set('Authorization', as(ADVISOR_ID));
    expect(locked.statusCode).toBe(409);
    expect(locked.body.message).toMatch(/can no longer be edited/);
    mockDraft(draftOf({ term: null }));
    expect((await request(app).get(url).set('Authorization', as(ADVISOR_ID))).statusCode).toBe(409);
  });

  it('returns no options and a reason for an empty draft', async () => {
    mockDraft(draftOf({ courses: [] }));
    const res = await request(app).get(url).set('Authorization', as(ADVISOR_ID));
    expect(res.statusCode).toBe(200);
    expect(res.body.options).toEqual([]);
    expect(res.body.message).toBe('Add courses to the draft before asking for a timetable.');
  });

  it('hides other advisors\' students and refuses students and anonymous callers', async () => {
    mockDraft(draftOf());
    expect((await request(app).get(url).set('Authorization', as(OTHER_ADVISOR_ID))).statusCode).toBe(404);
    expect((await request(app).get(url).set('Authorization', as(ADVISING_ID))).statusCode).toBe(403);
    expect((await request(app).get(url).set('Authorization', as(ADMIN_ID))).statusCode).toBe(403);
    expect((await request(app).get(url)).statusCode).toBe(401);
  });
});

describe('2. Term demand planner', () => {
  const c1 = course('CSEN 501', { tutorialHours: 0 });
  const c2 = course('CSEN 503', { tutorialHours: 0 });
  const students = [1, 2, 3].map(() => ({ _id: oid(), faculty: 'MET', major: 'CS', currentSemester: 5 }));
  const mockDemand = (offerings) => {
    jest.spyOn(Term, 'find').mockImplementation(() => query([term]));
    jest.spyOn(User, 'find').mockImplementation(() => query(students));
    jest.spyOn(Course, 'find').mockImplementation(() => query([c1, c2]));
    jest.spyOn(CourseOffering, 'find').mockImplementation(() => query(offerings));
    jest.spyOn(CourseRegistration, 'find').mockImplementation(() => query([]));
    jest.spyOn(AdvisingScheduleDraft, 'find').mockImplementation(() => query([]));
  };
  const url = `/api/offerings/demand/term/${TERM_ID}`;

  it('shows the administrator need against seats and the shortfall first', async () => {
    mockDemand([
      { _id: oid(), course: c1._id, published: true, slots: [slot('Lecture', 1, 'Sunday', '08:15', '09:45', { maxCapacity: 40 })] },
      { _id: oid(), course: c2._id, published: true, slots: [slot('Lecture', 1, 'Monday', '08:15', '09:45', { maxCapacity: 2 })] },
    ]);
    const res = await request(app).get(url).set('Authorization', as(ADMIN_ID));
    expect(res.statusCode).toBe(200);
    expect(res.body.term).toMatchObject({ name: 'Winter', academicYear: '2026/2027' });
    expect(res.body.rows.map((row) => row.code)).toEqual(['CSEN 503', 'CSEN 501']);
    expect(res.body.rows[0]).toMatchObject({ need: 3, seats: 2, shortfall: 1, status: 'shortfall', bottleneck: 'Lecture', nextGroupNumber: 2 });
    expect(res.body.rows[1]).toMatchObject({ need: 3, seats: 40, shortfall: 0, status: 'ok' });
    expect(res.body.summary).toMatchObject({ courses: 2, shortfalls: 1, studentsWithoutSeat: 1, students: 3 });
    // Only active, enrolled students are counted.
    expect(User.find).toHaveBeenCalledWith(expect.objectContaining({ isActive: { $ne: false }, enrollmentStatus: { $ne: 'inactive' } }));
  });

  it('validates the term and is for administrators only', async () => {
    mockDemand([]);
    expect((await request(app).get('/api/offerings/demand/term/not-an-id').set('Authorization', as(ADMIN_ID))).statusCode).toBe(400);
    expect((await request(app).get(`/api/offerings/demand/term/${oid()}`).set('Authorization', as(ADMIN_ID))).statusCode).toBe(404);
    expect((await request(app).get(url).set('Authorization', as(COORD_ID))).statusCode).toBe(403);
    expect((await request(app).get(url).set('Authorization', as(ADVISING_ID))).statusCode).toBe(403);
    expect((await request(app).get(url)).statusCode).toBe(401);
  });

  it('still shows a term with no offerings and no students', async () => {
    mockDemand([]);
    jest.spyOn(User, 'find').mockImplementation(() => query([]));
    const res = await request(app).get(url).set('Authorization', as(ADMIN_ID));
    expect(res.statusCode).toBe(200);
    expect(res.body.rows).toEqual([]);
    expect(res.body.summary).toMatchObject({ courses: 0, shortfalls: 0 });
  });

  describe('POST /api/offerings/:id/slots (add a group)', () => {
    let offering;
    let others;
    const body = (over = {}) => ({ type: 'Lecture', groupNumber: 2, day: 'Monday', startTime: '08:15', endTime: '09:45', room: 'H9', maxCapacity: 30, ...over });
    beforeEach(() => {
      offering = new CourseOffering({ course: new mongoose.Types.ObjectId(), term: TERM_ID, instructors: ['Dr. A'], published: true,
        slots: [{ type: 'Lecture', groupNumber: 1, day: 'Sunday', startTime: '08:15', endTime: '09:45', room: 'H1', maxCapacity: 2, assignedCount: 2 }] });
      offering.course = new Course({ code: 'CSEN 503', name: 'CSEN 503', creditHours: 4, type: 'core' });
      others = [];
      jest.spyOn(CourseOffering, 'findById').mockImplementation(() => ({ populate: jest.fn().mockResolvedValue(offering) }));
      jest.spyOn(CourseOffering, 'find').mockImplementation(() => query(others));
      jest.spyOn(CourseOffering, 'updateOne').mockResolvedValue({ matchedCount: 1, modifiedCount: 1 });
    });
    const post = (payload, who = ADMIN_ID) => request(app).post(`/api/offerings/${offering._id}/slots`).set('Authorization', as(who)).send(payload);

    it('adds the group with no students assigned, only if that group does not exist yet', async () => {
      const res = await post(body({ groupNumber: '2', maxCapacity: '30', assignedCount: 99 }));
      expect(res.statusCode).toBe(201);
      const [filter, update] = CourseOffering.updateOne.mock.calls[0];
      expect(filter.slots).toEqual({ $not: { $elemMatch: { type: 'Lecture', groupNumber: 2 } } });
      expect(update.$push.slots).toEqual({ type: 'Lecture', groupNumber: 2, day: 'Monday', startTime: '08:15', endTime: '09:45', room: 'H9', maxCapacity: 30, assignedCount: 0 });
    });

    it('rejects invalid values with a message per field', async () => {
      const res = await post(body({ type: 'Seminar', groupNumber: 0, day: 'Friday', startTime: '9', endTime: '08:00', room: ' ', maxCapacity: 0 }));
      expect(res.statusCode).toBe(400);
      expect(Object.keys(res.body.errors).sort()).toEqual(['day', 'groupNumber', 'maxCapacity', 'room', 'startTime', 'type']);
      expect(CourseOffering.updateOne).not.toHaveBeenCalled();
      const order = await post(body({ startTime: '10:00', endTime: '09:00' }));
      expect(order.body.errors.endTime).toBe('End time must be after the start time');
      expect((await post({})).statusCode).toBe(400);
    });

    it('rejects a group number that is already used', async () => {
      const res = await post(body({ groupNumber: 1 }));
      expect(res.statusCode).toBe(400);
      expect(res.body.errors.groupNumber).toBe('Lecture group 1 already exists');
    });

    it('rejects a room or instructor clash', async () => {
      const sameRoom = await post(body({ day: 'Sunday', room: 'H1' }));
      expect(sameRoom.statusCode).toBe(409);
      expect(sameRoom.body.clashes[0]).toMatch(/Room H1 is already used by CSEN 503 Lecture 1/);
      const other = new CourseOffering({ course: new mongoose.Types.ObjectId(), term: TERM_ID, instructors: ['Dr. A'],
        slots: [{ type: 'Lecture', groupNumber: 1, day: 'Monday', startTime: '09:00', endTime: '10:30', room: 'H2', maxCapacity: 50 }] });
      other.course = new Course({ code: 'MATH 501', name: 'Math', creditHours: 4, type: 'core' });
      others = [other];
      const teacher = await post(body());
      expect(teacher.statusCode).toBe(409);
      expect(teacher.body.clashes[0]).toMatch(/Dr. A already teaches MATH 501/);
      expect(CourseOffering.updateOne).not.toHaveBeenCalled();
    });

    it('answers 409 if someone else added the same group first', async () => {
      CourseOffering.updateOne.mockResolvedValue({ matchedCount: 0, modifiedCount: 0 });
      const res = await post(body());
      expect(res.statusCode).toBe(409);
      expect(res.body.message).toMatch(/already exists/);
    });

    it('answers 404 for an unknown offering and 403 for other roles', async () => {
      expect((await post(body(), COORD_ID)).statusCode).toBe(403);
      CourseOffering.findById.mockImplementation(() => ({ populate: jest.fn().mockResolvedValue(null) }));
      expect((await post(body())).statusCode).toBe(404);
      expect((await request(app).post('/api/offerings/not-an-id/slots').set('Authorization', as(ADMIN_ID)).send(body())).statusCode).toBe(404);
    });
  });
});

describe('3. Probation early-warning and recovery planner', () => {
  const R1 = oid(); const R2 = oid(); const R3 = oid(); const R4 = oid();
  const reg = (id, code, creditHours, grade) => ({ _id: id, status: 'registered', ...(grade ? { grade, academicResult: grade === 'F' ? 'failed' : 'passed' } : {}),
    offering: { course: { _id: oid(), code, name: `${code} name`, creditHours } },
    term: grade ? { name: 'Spring', academicYear: '2025/2026', termStart: new Date('2026-02-01') } : { name: 'Winter', academicYear: '2026/2027', termStart: new Date('2026-09-01') } });
  const registrations = [reg(R1, 'CSEN 301', 6, 'C'), reg(R2, 'CSEN 302', 6, 'C-'), reg(R3, 'CSEN 501', 6), reg(R4, 'CSEN 503', 6)];
  const mockPlanner = (plan = null) => {
    jest.spyOn(CourseRegistration, 'find').mockImplementation(() => query(registrations));
    jest.spyOn(GpaPlan, 'findOne').mockImplementation(() => query(plan));
    jest.spyOn(GpaPlan, 'findOneAndUpdate').mockImplementation(() => query({ updatedAt: new Date('2026-12-12T10:00:00Z') }));
  };

  it('shows a student their current GPA, the courses they are taking and the grade scale', async () => {
    mockPlanner();
    const res = await request(app).get('/api/gpa-planner/me').set('Authorization', as(ADVISING_ID));
    expect(res.statusCode).toBe(200);
    expect(res.body.current).toEqual({ gpa: 3.2, creditHours: 12, standing: 'Good Academic Standing' });
    expect(res.body.projected.gpa).toBe(3.2);
    expect(res.body.probationLine).toBe(3.7);
    expect(res.body.courses.map((c) => c.code)).toEqual(['CSEN 501', 'CSEN 503']);
    expect(res.body.grades).toEqual(['A+', 'A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-', 'D+', 'D', 'F']);
    expect(res.body.savedAt).toBeNull();
    expect(res.body.student).toMatchObject({ studentId: '64-20001', recordedGpa: 3.5 });
  });

  it('restores the saved expected grades', async () => {
    mockPlanner({ grades: [{ registration: R3, courseCode: 'CSEN 501', grade: 'F' }], updatedAt: new Date('2026-12-01') });
    const res = await request(app).get('/api/gpa-planner/me').set('Authorization', as(NORMAL_ID));
    expect(res.statusCode).toBe(200);
    expect(res.body.courses[0]).toMatchObject({ code: 'CSEN 501', expectedGrade: 'F' });
    expect(res.body.projected.gpa).toBe(3.8);
    expect(res.body.projected.standing).toBe('Probation');
    expect(res.body.crossesLine).toBe(true);
    expect(res.body.savedAt).toBeTruthy();
  });

  it('previews a projection without saving and flips the standing', async () => {
    mockPlanner();
    const bad = await request(app).post('/api/gpa-planner/me/preview').set('Authorization', as(ADVISING_ID))
      .send({ grades: [{ registrationId: R3, grade: 'F' }, { registrationId: R4, grade: 'D' }] });
    expect(bad.statusCode).toBe(200);
    expect(bad.body.projected).toMatchObject({ gpa: 3.8, standing: 'Probation' });
    const good = await request(app).post('/api/gpa-planner/me/preview').set('Authorization', as(ADVISING_ID))
      .send({ grades: [{ registrationId: R3, grade: 'B' }, { registrationId: R4, grade: '' }] });
    expect(good.body.projected).toMatchObject({ gpa: 2.8, standing: 'Good Academic Standing' });
    expect(good.body.target).toMatchObject({ achievable: true, courses: 1 });
    expect(GpaPlan.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('rejects bad input', async () => {
    mockPlanner();
    const send = (payload) => request(app).post('/api/gpa-planner/me/preview').set('Authorization', as(ADVISING_ID)).send(payload);
    expect((await send({})).statusCode).toBe(400);
    expect((await send({ grades: 'A' })).statusCode).toBe(400);
    const graded = await send({ grades: [{ registrationId: R1, grade: 'A' }] }); // already has a result
    expect(graded.statusCode).toBe(400);
    expect(graded.body.message).toBe('An expected grade refers to a course you are not taking now');
    expect((await send({ grades: [{ registrationId: oid(), grade: 'A' }] })).statusCode).toBe(400);
    expect((await send({ grades: [{ registrationId: 'x', grade: 'A' }] })).statusCode).toBe(400);
    expect((await send({ grades: [null] })).statusCode).toBe(400);
    const grade = await send({ grades: [{ registrationId: R3, grade: 'E' }] });
    expect(grade.statusCode).toBe(400);
    expect(grade.body.message).toMatch(/Choose a grade from A\+/);
    expect((await send({ grades: [{ registrationId: R3, grade: 2.0 }] })).statusCode).toBe(400);
    expect((await send({ grades: Array.from({ length: 61 }, () => ({ registrationId: R3, grade: 'A' })) })).statusCode).toBe(400);
  });

  it('saves the expected grades with the projection', async () => {
    mockPlanner();
    const res = await request(app).put('/api/gpa-planner/me').set('Authorization', as(ADVISING_ID))
      .send({ grades: [{ registrationId: R3, grade: 'f' }, { registrationId: R4, grade: 'D' }] });
    expect(res.statusCode).toBe(200);
    expect(res.body.message).toBe('Expected grades saved. Your advisor can now see this projection.');
    const [filter, update, options] = GpaPlan.findOneAndUpdate.mock.calls[0];
    expect(String(filter.student)).toBe(ADVISING_ID);
    expect(update.$set).toEqual({
      grades: [{ registration: R3, courseCode: 'CSEN 501', grade: 'F' }, { registration: R4, courseCode: 'CSEN 503', grade: 'D' }],
      projectedGpa: 3.8, projectedStanding: 'Probation',
    });
    expect(options).toMatchObject({ upsert: true, runValidators: true });
  });

  it('clears the plan when every grade is removed', async () => {
    mockPlanner();
    const res = await request(app).put('/api/gpa-planner/me').set('Authorization', as(ADVISING_ID)).send({ grades: [] });
    expect(res.statusCode).toBe(200);
    expect(res.body.message).toBe('Expected grades cleared.');
    expect(GpaPlan.findOneAndUpdate.mock.calls[0][1].$set).toEqual({ grades: [], projectedGpa: null, projectedStanding: null });
  });

  it('keeps the planner for students and the watchlist for advisors and coordinators', async () => {
    mockPlanner();
    jest.spyOn(User, 'find').mockImplementation(() => query([]));
    jest.spyOn(GpaPlan, 'find').mockImplementation(() => query([]));
    for (const who of [ADVISOR_ID, COORD_ID, ADMIN_ID]) {
      expect((await request(app).get('/api/gpa-planner/me').set('Authorization', as(who))).statusCode).toBe(403);
      expect((await request(app).put('/api/gpa-planner/me').set('Authorization', as(who)).send({ grades: [] })).statusCode).toBe(403);
    }
    for (const who of [ADVISING_ID, NORMAL_ID, ADMIN_ID]) {
      expect((await request(app).get('/api/gpa-planner/watchlist').set('Authorization', as(who))).statusCode).toBe(403);
    }
    expect((await request(app).get('/api/gpa-planner/me')).statusCode).toBe(401);
  });

  describe('watchlist', () => {
    const s = (fullName, gpa, over = {}) => ({ _id: oid(), fullName, studentId: '64-00000', email: 'x@y.z', role: ROLES.ADVISING_STUDENT, major: 'CS', currentSemester: 5, gpa, ...over });
    const near = s('Near Risk', 3.6);
    const onProbation = s('On Probation', 3.9);
    const safe = s('Safe Student', 2.0);
    const farGone = s('Far Gone', 4.8);
    const slipping = s('Slipping Student', 3.0);

    it('lists students close to the line, closest first, with their saved projection', async () => {
      jest.spyOn(User, 'find').mockImplementation(() => query([near, onProbation, safe, farGone, slipping]));
      jest.spyOn(GpaPlan, 'find').mockImplementation(() => query([
        { student: onProbation._id, grades: [{ grade: 'B' }], projectedGpa: 3.5, updatedAt: new Date('2026-12-10') },
        { student: slipping._id, grades: [{ grade: 'F' }], projectedGpa: 3.8, updatedAt: new Date('2026-12-11') },
        { student: safe._id, grades: [], projectedGpa: 3.7, updatedAt: new Date('2026-12-11') }, // cleared plan: ignored
      ]));
      const res = await request(app).get('/api/gpa-planner/watchlist').set('Authorization', as(ADVISOR_ID));
      expect(res.statusCode).toBe(200);
      expect(res.body.students.map((row) => row.fullName)).toEqual(['Near Risk', 'On Probation', 'Slipping Student']);
      expect(res.body.students[0]).toMatchObject({ gpa: 3.6, status: 'At risk', distance: 0.1, projectedGpa: null, outlook: 'No projection yet' });
      expect(res.body.students[1]).toMatchObject({ status: 'On probation', projectedGpa: 3.5, projectedStanding: 'Good Academic Standing', outlook: 'Expected to recover' });
      expect(res.body.students[2]).toMatchObject({ status: 'At risk', projectedGpa: 3.8, outlook: 'Expected to enter probation' });
      expect(res.body.summary).toEqual({ total: 3, atRisk: 2, onProbation: 1, withProjection: 2, expectedToEnter: 1, expectedToRecover: 1 });
      // An advisor is limited to their own assigned students.
      expect(User.find.mock.calls[0][0]).toMatchObject({ advisor: users[ADVISOR_ID]._id, role: ROLES.ADVISING_STUDENT });
    });

    it('lets the coordinator see every student and copes with an empty list', async () => {
      jest.spyOn(User, 'find').mockImplementation(() => query([]));
      const plans = jest.spyOn(GpaPlan, 'find').mockImplementation(() => query([]));
      const res = await request(app).get('/api/gpa-planner/watchlist').set('Authorization', as(COORD_ID));
      expect(res.statusCode).toBe(200);
      expect(res.body.students).toEqual([]);
      expect(res.body.summary.total).toBe(0);
      expect(User.find.mock.calls[0][0].role).toEqual({ $in: [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT] });
      expect(User.find.mock.calls[0][0].advisor).toBeUndefined();
      expect(plans).not.toHaveBeenCalled();
    });
  });
});

describe('4. Graduation roadmap', () => {
  const catalog = [
    course('CSEN 102', { recommendedSemester: 1, offeringSeason: ['Winter'] }),
    course('CSEN 202', { recommendedSemester: 2, offeringSeason: ['Spring'], prerequisites: ['CSEN 102'] }),
    course('CSEN 301', { recommendedSemester: 3, offeringSeason: ['Winter'], prerequisites: ['CSEN 202'] }),
    course('CSEN 901', { type: 'elective', recommendedSemester: 9 }),
  ];
  const past = { _id: oid(), name: 'Winter', academicYear: '2025/2026', termStart: new Date('2025-09-01'), termEnd: new Date('2026-01-31') };
  const mockRoadmap = () => {
    jest.spyOn(CourseRegistration, 'find').mockImplementation(() => query([
      { _id: oid(), status: 'registered', academicResult: 'passed', grade: 'B', offering: { course: catalog[0] }, term: past },
    ]));
    jest.spyOn(Course, 'find').mockImplementation(() => query(catalog));
    jest.spyOn(Term, 'findOne').mockImplementation(() => query(null));
    jest.spyOn(Term, 'find').mockImplementation(() => query([]));
    jest.spyOn(MandatoryCourseRemovalRequest, 'find').mockImplementation(() => query([]));
    jest.spyOn(ExitExamDecision, 'findOne').mockImplementation(() => query(null));
  };

  it('gives a student their map, the earliest graduation term and the delay of each course', async () => {
    mockRoadmap();
    const res = await request(app).get('/api/graduation-roadmap/me').set('Authorization', as(NORMAL_ID));
    expect(res.statusCode).toBe(200);
    expect(res.body.student).toMatchObject({ studentId: '64-30001', major: 'CS' });
    expect(res.body.courses.map((c) => [c.code, c.status])).toEqual([['CSEN 102', 'passed'], ['CSEN 202', 'remaining'], ['CSEN 301', 'remaining']]);
    expect(res.body.graduation.known).toBe(true);
    expect(res.body.graduation.term).toMatch(/^Winter \d{4}\/\d{4}$/);
    const c202 = res.body.courses.find((c) => c.code === 'CSEN 202');
    expect(c202.impact.delayTerms).toBe(2);
    expect(c202.impact.message).toMatch(/^Failing this delays graduation by 2 terms, to Winter/);
    expect(c202.dependents).toEqual(['CSEN 301']);
    expect(res.body.summary).toMatchObject({ total: 3, passed: 1, remaining: 2, criticalCourses: 2 });
  });

  it('lets an advisor open their own student only, and the coordinator any student', async () => {
    mockRoadmap();
    const url = `/api/graduation-roadmap/student/${ADVISING_ID}`;
    expect((await request(app).get(url).set('Authorization', as(ADVISOR_ID))).statusCode).toBe(200);
    expect((await request(app).get(url).set('Authorization', as(OTHER_ADVISOR_ID))).statusCode).toBe(404);
    expect((await request(app).get(url).set('Authorization', as(COORD_ID))).statusCode).toBe(200);
    expect((await request(app).get(`/api/graduation-roadmap/student/${NORMAL_ID}`).set('Authorization', as(ADVISOR_ID))).statusCode).toBe(404);
  });

  it('finds a student by university id and answers 404 for unknown or non-student ids', async () => {
    mockRoadmap();
    jest.spyOn(User, 'findOne').mockImplementation((filter) => query(filter.studentId === '64-20001' ? users[ADVISING_ID] : null));
    expect((await request(app).get('/api/graduation-roadmap/student/64-20001').set('Authorization', as(COORD_ID))).statusCode).toBe(200);
    expect((await request(app).get('/api/graduation-roadmap/student/64-99999').set('Authorization', as(COORD_ID))).statusCode).toBe(404);
    expect((await request(app).get('/api/graduation-roadmap/student/nonsense').set('Authorization', as(COORD_ID))).statusCode).toBe(404);
    expect((await request(app).get(`/api/graduation-roadmap/student/${ADVISOR_ID}`).set('Authorization', as(COORD_ID))).statusCode).toBe(404);
    expect((await request(app).get(`/api/graduation-roadmap/student/${oid()}`).set('Authorization', as(COORD_ID))).statusCode).toBe(404);
  });

  it('enforces roles', async () => {
    mockRoadmap();
    expect((await request(app).get('/api/graduation-roadmap/me').set('Authorization', as(ADVISOR_ID))).statusCode).toBe(403);
    expect((await request(app).get(`/api/graduation-roadmap/student/${ADVISING_ID}`).set('Authorization', as(NORMAL_ID))).statusCode).toBe(403);
    expect((await request(app).get(`/api/graduation-roadmap/student/${ADVISING_ID}`).set('Authorization', as(ADMIN_ID))).statusCode).toBe(403);
    expect((await request(app).get('/api/graduation-roadmap/me')).statusCode).toBe(401);
  });

  it('answers with an empty map for a student without a major', async () => {
    mockRoadmap();
    const noMajor = oid();
    users[noMajor] = { ...users[NORMAL_ID], _id: noMajor, major: undefined };
    const res = await request(app).get('/api/graduation-roadmap/me').set('Authorization', as(noMajor));
    delete users[noMajor];
    expect(res.statusCode).toBe(200);
    expect(res.body.courses).toEqual([]);
    expect(res.body.graduation.message).toBe('All required courses are completed.');
  });
});

describe('5. Request turnaround tracker with auto-escalation', () => {
  const hoursAgo = (hours) => new Date(Date.now() - hours * 3600000);
  const omar = { _id: ADVISING_ID, fullName: 'Omar Hassan', studentId: '64-20001' };
  const EXIT_ID = oid(); const EHR_ID = oid();
  const mockRecords = ({ exitExams = [], extraHours = [], notifications = [] } = {}) => {
    jest.spyOn(ExtraHoursRequest, 'find').mockImplementation(() => query(extraHours));
    jest.spyOn(MandatoryCourseRemovalRequest, 'find').mockImplementation(() => query([]));
    jest.spyOn(SlotChangeRequest, 'find').mockImplementation(() => query([]));
    jest.spyOn(ExitExamRequest, 'find').mockImplementation(() => query(exitExams));
    jest.spyOn(GraduationPlan, 'find').mockImplementation(() => query([]));
    jest.spyOn(FinancialReversalRequest, 'find').mockImplementation(() => query([]));
    jest.spyOn(WorkflowAction, 'find').mockImplementation(() => query([]));
    jest.spyOn(AdvisingScheduleDraft, 'find').mockImplementation(() => query([]));
    jest.spyOn(Notification, 'find').mockImplementation(() => query(notifications));
    jest.spyOn(Notification, 'init').mockResolvedValue();
    jest.spyOn(Notification, 'updateOne').mockResolvedValue({ upsertedCount: 1 });
    jest.spyOn(User, 'find').mockImplementation(() => query([{ _id: COORD_ID }]));
  };
  const overdueExam = { _id: EXIT_ID, student: omar, courseCode: 'MATH 301', status: 'Pending', createdAt: hoursAgo(100) };
  const decidedRequest = { _id: EHR_ID, student: omar, code: 'EHR-1', requestedHours: 3, createdAt: hoursAgo(30), updatedAt: hoursAgo(20),
    decision: { status: 'Rejected', at: hoursAgo(20) } };

  it('reports waiting time per request type and step, and the overdue requests', async () => {
    mockRecords({ exitExams: [overdueExam], extraHours: [decidedRequest] });
    const res = await request(app).get('/api/turnaround').set('Authorization', as(COORD_ID));
    expect(res.statusCode).toBe(200);
    expect(res.body.rows).toHaveLength(9);
    const row = (key) => res.body.rows.find((item) => item.key === key);
    expect(row('extra_hours_decision')).toMatchObject({ type: 'Extra-hours request', step: 'Coordinator decision', targetHours: 48, completed: 1, averageHours: 10, withinTarget: 100 });
    expect(row('exit_exam_decision')).toMatchObject({ pending: 1, overdue: 1 });
    expect(res.body.overdue).toHaveLength(1);
    expect(res.body.overdue[0]).toMatchObject({ type: 'Exit-exam request', step: 'Coordinator decision', escalated: false, targetHours: 48,
      student: { fullName: 'Omar Hassan', studentId: '64-20001' } });
    expect(res.body.overdue[0].waitingHours).toBeCloseTo(100, 0);
    expect(res.body.summary).toMatchObject({ completed: 1, pending: 1, overdue: 1, escalated: 0, withinTarget: 100 });
    expect(Notification.updateOne).not.toHaveBeenCalled(); // reading never escalates
  });

  it('shows which overdue requests were already escalated', async () => {
    const when = hoursAgo(3);
    mockRecords({ exitExams: [overdueExam], notifications: [{ reminderKey: `turnaround:exit_exam_decision:${EXIT_ID}:${COORD_ID}`, createdAt: when }] });
    const res = await request(app).get('/api/turnaround').set('Authorization', as(ADMIN_ID));
    expect(res.statusCode).toBe(200);
    expect(res.body.overdue[0].escalated).toBe(true);
    expect(new Date(res.body.overdue[0].escalatedAt).getTime()).toBe(when.getTime());
    expect(res.body.summary.escalated).toBe(1);
  });

  it('escalates an overdue request to the coordinator once', async () => {
    mockRecords({ exitExams: [overdueExam] });
    const res = await request(app).post('/api/turnaround/escalate').set('Authorization', as(COORD_ID));
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({ message: '1 overdue request was escalated.', overdue: 1, escalated: 1, notifications: 1 });
    expect(res.body.report.rows).toHaveLength(9);
    const [filter, update, options] = Notification.updateOne.mock.calls[0];
    expect(filter).toEqual({ reminderKey: `turnaround:exit_exam_decision:${EXIT_ID}:${COORD_ID}` });
    expect(update.$setOnInsert).toMatchObject({ user: COORD_ID, type: 'warning', read: false, category: 'turnaround_escalation',
      meta: { entityType: 'turnaround_escalation', entityId: EXIT_ID, studentName: 'Omar Hassan', studentId: '64-20001' } });
    expect(update.$setOnInsert.message).toMatch(/^Overdue exit-exam request: MATH 301 · exit exam for Omar Hassan \(64-20001\) has waited 4 days 4 hours at "Coordinator decision" \(target 2 days\)\. Escalated for your follow-up\.$/);
    expect(options).toMatchObject({ upsert: true });

    // Running it again inserts nothing: the reminder key already exists.
    Notification.updateOne.mockResolvedValue({ upsertedCount: 0 });
    const again = await request(app).post('/api/turnaround/escalate').set('Authorization', as(COORD_ID));
    expect(again.body).toMatchObject({ message: 'Every overdue request has already been escalated.', overdue: 1, escalated: 0, notifications: 0 });
  });

  it('survives another server escalating at the same moment', async () => {
    mockRecords({ exitExams: [overdueExam] });
    Notification.updateOne.mockRejectedValue(Object.assign(new Error('duplicate key'), { code: 11000 }));
    const res = await request(app).post('/api/turnaround/escalate').set('Authorization', as(COORD_ID));
    expect(res.statusCode).toBe(200);
    expect(res.body.escalated).toBe(0);
  });

  it('does nothing when no request is overdue or no coordinator is active', async () => {
    mockRecords({ extraHours: [decidedRequest] });
    const none = await request(app).post('/api/turnaround/escalate').set('Authorization', as(COORD_ID));
    expect(none.body).toMatchObject({ message: 'No request is past its target time.', overdue: 0, escalated: 0 });
    expect(Notification.updateOne).not.toHaveBeenCalled();
    mockRecords({ exitExams: [overdueExam] });
    User.find.mockImplementation(() => query([]));
    const nobody = await request(app).post('/api/turnaround/escalate').set('Authorization', as(COORD_ID));
    expect(nobody.body).toMatchObject({ overdue: 1, escalated: 0, notifications: 0 });
    expect(Notification.updateOne).not.toHaveBeenCalled();
  });

  it('reports a database failure as an error, not as "nothing overdue"', async () => {
    mockRecords({ exitExams: [overdueExam] });
    Notification.updateOne.mockRejectedValue(new Error('connection lost'));
    expect((await request(app).post('/api/turnaround/escalate').set('Authorization', as(COORD_ID))).statusCode).toBe(500);
    ExitExamRequest.find.mockImplementation(() => { throw new Error('connection lost'); });
    expect((await request(app).get('/api/turnaround').set('Authorization', as(COORD_ID))).statusCode).toBe(500);
  });

  it('enforces roles', async () => {
    mockRecords();
    for (const who of [ADVISOR_ID, ADVISING_ID, NORMAL_ID]) {
      expect((await request(app).get('/api/turnaround').set('Authorization', as(who))).statusCode).toBe(403);
    }
    expect((await request(app).post('/api/turnaround/escalate').set('Authorization', as(ADMIN_ID))).statusCode).toBe(403);
    expect((await request(app).get('/api/turnaround')).statusCode).toBe(401);
  });

  it('adds an escalation notification category only coordinators and administrators receive', () => {
    const category = NOTIFICATION_CATEGORIES.TURNAROUND_ESCALATION;
    expect(category).toBe('turnaround_escalation');
    expect(Notification.schema.path('category').enumValues).toContain(category);
    expect(isCategoryAllowedForRole(category, ROLES.COORDINATOR)).toBe(true);
    expect(isCategoryAllowedForRole(category, ROLES.ADMINISTRATOR)).toBe(true);
    expect(isCategoryAllowedForRole(category, ROLES.ADVISOR)).toBe(false);
    expect(isCategoryAllowedForRole(category, ROLES.ADVISING_STUDENT)).toBe(false);
    expect(isCategoryAllowedForRole(category, ROLES.NORMAL_STUDENT)).toBe(false);
  });
});

describe('Turnaround demo seed script', () => {
  const { createDemo, removeDemo } = require('../scripts/seedTurnaroundDemo');
  const NOW = new Date('2026-12-12T12:00:00Z');

  it('creates one back-dated pending request for each of the first two students with a failed course', async () => {
    const s1 = { _id: oid(), fullName: 'No Fails', studentId: '64-1', advisor: ADVISOR_ID };
    const s2 = { _id: oid(), fullName: 'Omar Hassan', studentId: '64-2', advisor: ADVISOR_ID };
    const s3 = { _id: oid(), fullName: 'Sara Ali', studentId: '64-3', advisor: ADVISOR_ID };
    const s4 = { _id: oid(), fullName: 'Extra Student', studentId: '64-4', advisor: ADVISOR_ID };
    const courseId = oid();
    const models = {
      User: { find: jest.fn(() => query([s1, s2, s3, s4])) },
      CourseRegistration: { find: jest.fn((filter) => query(String(filter.student) === s1._id ? [] : [{ offering: { course: { _id: courseId, code: 'MATH 501' } } }])) },
      ExitExamRequest: { create: jest.fn() },
      MandatoryCourseRemovalRequest: { create: jest.fn() },
    };
    const created = await createDemo(models, NOW);
    expect(created).toHaveLength(2);
    expect(models.User.find.mock.calls[0][0]).toMatchObject({ role: ROLES.ADVISING_STUDENT, advisor: { $ne: null } });
    const exam = models.ExitExamRequest.create.mock.calls[0][0];
    expect(exam).toMatchObject({ student: s2._id, advisor: ADVISOR_ID, courseCode: 'MATH 501', status: 'Pending', createdAt: new Date('2026-12-07T12:00:00Z') });
    expect(exam.reason).toMatch(/^\[Turnaround demo\]/);
    const removal = models.MandatoryCourseRemovalRequest.create.mock.calls[0][0];
    expect(removal).toMatchObject({ student: s3._id, course: courseId, courseCode: 'MATH 501', status: 'Pending', reasonType: 'First makeup eligibility', submittedAt: new Date('2026-12-09T12:00:00Z') });
    // Both pass the real schemas, and both are past the 48-hour target.
    expect(new ExitExamRequest(exam).validateSync()).toBeUndefined();
    expect(new MandatoryCourseRemovalRequest(removal).validateSync()).toBeUndefined();
    expect(models.ExitExamRequest.create).toHaveBeenCalledTimes(1);
    expect(models.MandatoryCourseRemovalRequest.create).toHaveBeenCalledTimes(1);
  });

  it('creates nothing when no student has a failed course, and removes only its own requests', async () => {
    const models = {
      User: { find: jest.fn(() => query([{ _id: oid(), advisor: ADVISOR_ID }])) },
      CourseRegistration: { find: jest.fn(() => query([])) },
      ExitExamRequest: { create: jest.fn(), find: jest.fn(() => query([{ _id: 'e1' }])), deleteMany: jest.fn().mockResolvedValue({ deletedCount: 1 }) },
      MandatoryCourseRemovalRequest: { create: jest.fn(), find: jest.fn(() => query([])), deleteMany: jest.fn().mockResolvedValue({ deletedCount: 0 }) },
      Notification: { deleteMany: jest.fn().mockResolvedValue({ deletedCount: 2 }) },
    };
    expect(await createDemo(models, NOW)).toEqual([]);
    expect(await removeDemo(models)).toBe(1);
    expect(models.ExitExamRequest.deleteMany).toHaveBeenCalledWith({ reason: { $regex: '^\\[Turnaround demo\\]' } });
    expect(models.Notification.deleteMany).toHaveBeenCalledWith({ reminderKey: { $regex: '^turnaround:[a-z_]+:e1:' } });
  });
});
