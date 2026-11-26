const request = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const Course = require('../src/models/Course');
const Term = require('../src/models/Term');
const AdvisingScheduleDraft = require('../src/models/AdvisingScheduleDraft');
const ExtraHoursRequest = require('../src/models/ExtraHoursRequest');
const FinancialRecord = require('../src/models/FinancialRecord');
const FinancialReversalRequest = require('../src/models/FinancialReversalRequest');
const { buildContext } = require('../src/controllers/draftScheduleController');
const { buildGraduationPlan, GraduationPlanError } = require('../src/services/graduationPlanService');
const app = require('../src/app');
const ROLES = require('../src/constants/roles');

// Req 83 - an Advisor requests extra credit hours for an advising student.

jest.mock('../src/models/User', () => ({ findById: jest.fn(), findOne: jest.fn(), find: jest.fn() }));
jest.mock('../src/controllers/draftScheduleController', () => ({
  ...jest.requireActual('../src/controllers/draftScheduleController'),
  buildContext: jest.fn(),
}));
jest.mock('../src/controllers/historyController', () => ({
  ...jest.requireActual('../src/controllers/historyController'),
  loadHistory: jest.fn(async () => ({ remainingCourses: [], completedCourses: [], currentCourses: [], exitExamSubstitution: null })),
}));
jest.mock('../src/services/graduationPlanService', () => ({
  ...jest.requireActual('../src/services/graduationPlanService'),
  buildGraduationPlan: jest.fn(),
}));
jest.mock('../src/services/notificationService', () => ({
  ...jest.requireActual('../src/services/notificationService'),
  notifyExtraHoursDecision: jest.fn(async () => []),
}));
jest.mock('../src/utils/recordWorkflowAction', () => jest.fn(async () => ({})));
const { notifyExtraHoursDecision } = require('../src/services/notificationService');
const recordWorkflowAction = require('../src/utils/recordWorkflowAction');

const ADVISOR_ID = '507f191e810c19729de860ea';
const OTHER_ADVISOR_ID = '507f191e810c19729de860ef';
const COORD_ID = '507f1f77bcf86cd799439011';
const STUDENT_ID = '507f191e810c19729de860eb';
const TERM_ID = '507f191e810c19729de860ec';

const users = {
  [ADVISOR_ID]: { _id: ADVISOR_ID, fullName: 'Dr. Advisor', email: 'advisor@guc.edu.eg', role: ROLES.ADVISOR, isActive: true, tokenVersion: 0 },
  [OTHER_ADVISOR_ID]: { _id: OTHER_ADVISOR_ID, fullName: 'Other Advisor', role: ROLES.ADVISOR, isActive: true, tokenVersion: 0 },
  [COORD_ID]: { _id: COORD_ID, fullName: 'Coordinator', role: ROLES.COORDINATOR, isActive: true, tokenVersion: 0 },
};
// Semester 5 => standard allowance 30; GPA 3.0 is not probation (probation starts at 3.7)
let student;
let draft;
let context;
let created;

const term = { _id: TERM_ID, name: 'Spring', academicYear: '2026/2027' };
const catalog = new Map([
  ['CSEN 501', { _id: '64b000000000000000000001', code: 'CSEN 501', type: 'core', creditHours: 6 }],
  ['CSEN 702', { _id: '64b000000000000000000002', code: 'CSEN 702', type: 'core', creditHours: 5 }],
  ['CSEN 603', { _id: '64b000000000000000000003', code: 'CSEN 603', type: 'core', creditHours: 4 }],
]);

const chain = (value) => {
  const q = {};
  for (const method of ['select', 'populate', 'sort', 'limit']) q[method] = jest.fn(() => q);
  q.lean = jest.fn(() => Promise.resolve(value));
  q.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return q;
};

const tokenFor = (id) => `Bearer ${jwt.sign({ id, tokenVersion: 0 }, process.env.JWT_SECRET)}`;

beforeEach(() => {
  process.env.JWT_SECRET = 'test-secret';
  jest.restoreAllMocks();
  jest.spyOn(FinancialReversalRequest, 'find').mockImplementation(() => chain([]));
  student = {
    _id: STUDENT_ID, studentId: '61-12345', fullName: 'Mariam Adel', email: 'mariam@student.guc.edu.eg',
    role: ROLES.ADVISING_STUDENT, advisor: ADVISOR_ID, faculty: 'MET', major: 'CS', currentSemester: 5, gpa: 3.0,
  };
  draft = { _id: 'd1', student: STUDENT_ID, status: 'Draft', term: TERM_ID, approvedExtraHours: 0, courses: [{ courseCode: 'CSEN 603', creditHours: 4 }] };
  context = {
    term,
    allowance: 30,
    onProbation: false,
    courseByCode: catalog,
    mandatory: [{ code: 'CSEN 501', name: 'Data Base I', status: 'failed', category: 'core', offeredInTerm: true }],
    eligible: [
      { code: 'CSEN 702', name: 'Microprocessors', category: 'core', creditHours: 5 },
      { code: 'CSEN 603', name: 'Software Engineering', category: 'core', creditHours: 4 },
    ],
    registrations: [],
    extraRequests: [],
  };
  created = null;

  User.findById.mockImplementation((id) => {
    const found = users[id] || (id === STUDENT_ID ? student : null);
    return chain(found);
  });
  User.findOne.mockImplementation(({ studentId }) => chain(studentId === student.studentId ? student : null));
  buildContext.mockImplementation(async () => context);
  buildGraduationPlan.mockImplementation(() => { throw new GraduationPlanError('Does not fit in one year'); });
  jest.spyOn(AdvisingScheduleDraft, 'findOne').mockImplementation(() => chain(draft));
  jest.spyOn(Course, 'find').mockImplementation(() => chain([{ code: 'CSEN 702' }]));
  jest.spyOn(Term, 'find').mockImplementation(() => chain([]));
  jest.spyOn(ExtraHoursRequest, 'find').mockImplementation(() => chain([]));
  // Run the real model validation so prices and totals are calculated as in production
  jest.spyOn(ExtraHoursRequest, 'create').mockImplementation(async (body) => {
    const doc = new ExtraHoursRequest(body);
    await doc.validate();
    created = doc;
    return doc;
  });
});

const submit = (body, as = ADVISOR_ID) => request(app)
  .post('/api/extra-hours-requests')
  .set('Authorization', tokenFor(as))
  .send({ studentId: STUDENT_ID, ...body });

describe('POST /api/extra-hours-requests (req 83)', () => {
  it('saves the courses, hours, itemized cost, eligibility checks and term, then answers with the request', async () => {
    const res = await submit({
      items: [{ courseCode: 'CSEN 501', hours: 2 }, { courseCode: 'CSEN 702', hours: 1 }],
      note: '  Needs Data Base I to graduate on time  ',
      // Values sent by the browser are ignored
      pricePerHour: 1, totalCost: 5, advisor: OTHER_ADVISOR_ID,
    });

    expect(res.statusCode).toBe(201);
    expect(res.body.message).toBe(`Extra-hours request ${created.code} for 3 hours sent to the Coordinator`);
    expect(res.body.request).toMatchObject({
      code: created.code,
      student: { studentId: '61-12345', fullName: 'Mariam Adel' },
      advisor: { fullName: 'Dr. Advisor' },
      term: { name: 'Spring', academicYear: '2026/2027' },
      requestedHours: 3,
      totalCost: 2800,
      decision: { status: 'Pending' },
      settlement: { option: null, status: null },
      eligibility: { onProbation: false, graduatingWithinYear: false, standardAllowance: 30, currentHours: 4, maxAllowedHours: 33, passed: true },
      history: [{ action: 'Submitted', note: 'Needs Data Base I to graduate on time', by: { fullName: 'Dr. Advisor' } }],
    });
    expect(res.body.request.items).toEqual([
      { code: 'CSEN 501', name: 'Data Base I', creditHours: 2, repeated: true, pricePerHour: 1000, subtotal: 2000 },
      { code: 'CSEN 702', name: 'Microprocessors', creditHours: 1, repeated: false, pricePerHour: 800, subtotal: 800 },
    ]);
    expect(String(created.advisor)).toBe(ADVISOR_ID);
    expect(String(created.term)).toBe(TERM_ID);
    expect(created.eligibility.notes).toContain('30 allowed + 0 already approved or requested + 3 in this request = 33 of 33 hours.');
  });

  it('also finds the student by GUC student ID', async () => {
    const res = await submit({ studentId: '61-12345', items: [{ courseCode: 'CSEN 702', hours: 2 }] });
    expect(res.statusCode).toBe(201);
    expect(res.body.request.totalCost).toBe(1600);
  });

  it('blocks a probation student', async () => {
    context.onProbation = true;
    context.allowance = 23;
    const res = await submit({ items: [{ courseCode: 'CSEN 702', hours: 1 }] });
    expect(res.statusCode).toBe(403);
    expect(res.body.message).toBe('Probation students cannot receive extra hours');
    expect(ExtraHoursRequest.create).not.toHaveBeenCalled();
  });

  it('keeps a student who does not graduate within one year to 3 hours above the standard allowance', async () => {
    const res = await submit({ items: [{ courseCode: 'CSEN 702', hours: 4 }] });
    expect(res.statusCode).toBe(400);
    expect(res.body.message).toBe('This request would raise the limit to 34 credit hours, above the 33-hour maximum.');
    expect(res.body.eligibility).toMatchObject({ passed: false, maxAllowedHours: 33, availableHours: 3 });
    expect(ExtraHoursRequest.create).not.toHaveBeenCalled();
  });

  it('lets a student graduating within one year reach 34 hours but not more', async () => {
    buildGraduationPlan.mockImplementation(() => ({ terms: [] }));
    const ok = await submit({ items: [{ courseCode: 'CSEN 702', hours: 4 }] });
    expect(ok.statusCode).toBe(201);
    expect(ok.body.request.eligibility).toMatchObject({ graduatingWithinYear: true, maxAllowedHours: 34 });

    const over = await submit({ items: [{ courseCode: 'CSEN 702', hours: 5 }] });
    expect(over.statusCode).toBe(400);
    expect(over.body.message).toMatch(/35 credit hours, above the 34-hour maximum/);
  });

  it('counts hours already approved or requested for the term', async () => {
    draft.approvedExtraHours = 2;
    const res = await submit({ items: [{ courseCode: 'CSEN 702', hours: 2 }] });
    expect(res.statusCode).toBe(400);
    expect(res.body.message).toMatch(/34 credit hours, above the 33-hour maximum/);
  });

  it('rejects hours outside the course credit hours, courses already in the draft or in another request', async () => {
    context.extraRequests = [{ code: 'EHR-OLD', requestedHours: 1, decision: { status: 'Pending' }, items: [{ code: 'CSEN 501' }] }];
    const res = await submit({ items: [
      { courseCode: 'CSEN 702', hours: 6 },
      { courseCode: 'CSEN 603', hours: 1 },
      { courseCode: 'CSEN 501', hours: 1 },
    ] });
    expect(res.statusCode).toBe(400);
    expect(res.body.errors).toEqual({
      'CSEN 702': 'Request a whole number of hours from 1 to 5 for CSEN 702',
      'CSEN 603': 'CSEN 603 cannot be requested for this student in this term',
      'CSEN 501': 'CSEN 501 is already in extra-hours request EHR-OLD',
    });
  });

  it('needs at least one course', async () => {
    const res = await submit({ items: [] });
    expect(res.statusCode).toBe(400);
    expect(res.body.message).toBe('Choose at least one course and the extra hours it needs');
  });

  it('needs an open draft schedule', async () => {
    draft = null;
    expect((await submit({ items: [{ courseCode: 'CSEN 702', hours: 1 }] })).body.message).toBe('Open a draft schedule for this student first');
    draft = { status: 'Processed', processedAt: new Date(), courses: [] };
    const processed = await submit({ items: [{ courseCode: 'CSEN 702', hours: 1 }] });
    expect(processed.statusCode).toBe(409);
    expect(processed.body.message).toBe('The schedule is "Processed", so courses cannot be added to it now');
  });

  it('limits the note length', async () => {
    const res = await submit({ items: [{ courseCode: 'CSEN 702', hours: 1 }], note: 'x'.repeat(1001) });
    expect(res.statusCode).toBe(400);
    expect(res.body.errors.note).toMatch(/under 1000 characters/);
  });

  it('is only for the student\'s own Advisor', async () => {
    expect((await submit({ items: [{ courseCode: 'CSEN 702', hours: 1 }] }, OTHER_ADVISOR_ID)).statusCode).toBe(404);
    expect((await submit({ items: [{ courseCode: 'CSEN 702', hours: 1 }] }, COORD_ID)).statusCode).toBe(403);
    expect(ExtraHoursRequest.create).not.toHaveBeenCalled();
  });
});

describe('GET /api/extra-hours-requests/options/:studentId (req 83)', () => {
  const load = (as = ADVISOR_ID) => request(app)
    .get(`/api/extra-hours-requests/options/${STUDENT_ID}`)
    .set('Authorization', tokenFor(as));

  it('returns the term, hours, eligibility, requestable courses with prices and earlier requests', async () => {
    ExtraHoursRequest.find.mockImplementation(() => chain([{
      _id: 'r1', code: 'EHR-OLD', student, advisor: users[ADVISOR_ID], term,
      items: [{ code: 'CSEN 702', name: 'Microprocessors', creditHours: 1, repeated: false, pricePerHour: 800, subtotal: 800 }],
      requestedHours: 1, totalCost: 800, decision: { status: 'Rejected' }, createdAt: new Date('2026-11-01'),
    }]));
    const res = await load();
    expect(res.statusCode).toBe(200);
    expect(res.body).toMatchObject({
      student: { studentId: '61-12345', currentSemester: 5 },
      term: { name: 'Spring', academicYear: '2026/2027' },
      draft: { status: 'Draft', open: true },
      prices: { repeated: 1000, new: 800 },
      rules: { maxTotalHours: 34, maxExtraNotGraduating: 3 },
      eligibility: { standardAllowance: 30, allowance: 30, currentHours: 4, committedHours: 0, maxAllowedHours: 33, availableHours: 3 },
      blockers: [],
    });
    expect(res.body.courses.map((c) => [c.code, c.repeated, c.pricePerHour, c.creditHours])).toEqual([
      ['CSEN 501', true, 1000, 6],
      ['CSEN 702', false, 800, 5],
    ]);
    expect(res.body.requests[0]).toMatchObject({ code: 'EHR-OLD', decision: { status: 'Rejected' }, totalCost: 800 });
  });

  it('explains why a probation student cannot get extra hours', async () => {
    context.onProbation = true;
    context.allowance = 23;
    const res = await load();
    expect(res.body.blockers).toEqual(['Probation students cannot receive extra hours.']);
    expect(res.body.eligibility.availableHours).toBe(0);
  });

  it('explains when no extra hours are left or there is no draft', async () => {
    student.currentSemester = 3; // allowance 34 is already the maximum
    context.allowance = 34;
    expect((await load()).body.blockers).toEqual([
      "No extra hours are left: the student's limit is already at the 34-hour maximum for this term.",
    ]);
    draft = null;
    expect((await load()).body.blockers).toContain('Open a draft schedule for this student first.');
  });

  it('is only for Advisors', async () => {
    expect((await load(COORD_ID)).statusCode).toBe(403);
    expect((await load(OTHER_ADVISOR_ID)).statusCode).toBe(404);
  });
});

// Reqs 84, 85 - the Coordinator views every request with its details and searches by student ID.
describe('GET /api/extra-hours-requests (reqs 84, 85)', () => {
  const stored = (over = {}) => ({
    _id: '64c000000000000000000001',
    code: 'EHR-ABC123',
    student,
    advisor: users[ADVISOR_ID],
    term,
    items: [
      { code: 'CSEN 501', name: 'Data Base I', creditHours: 2, repeated: true, pricePerHour: 1000, subtotal: 2000 },
      { code: 'CSEN 702', name: 'Microprocessors', creditHours: 1, repeated: false, pricePerHour: 800, subtotal: 800 },
    ],
    requestedHours: 3,
    totalCost: 2800,
    eligibility: { onProbation: false, graduatingWithinYear: false, standardAllowance: 30, currentHours: 28, maxAllowedHours: 33, passed: true, notes: ['Not on probation.'] },
    decision: { status: 'Pending' },
    settlement: { option: null, status: null },
    history: [{ action: 'Submitted', by: users[ADVISOR_ID], note: 'Graduation', at: new Date('2026-11-10') }],
    createdAt: new Date('2026-11-10T09:00:00Z'),
    ...over,
  });
  let lastFilter;
  let queryChain;
  beforeEach(() => {
    lastFilter = undefined;
    ExtraHoursRequest.find.mockImplementation((filter) => {
      lastFilter = filter;
      queryChain = chain([stored(), stored({ _id: '64c000000000000000000002', code: 'EHR-DEF456', decision: { status: 'Approved', note: 'OK', by: users[COORD_ID], at: new Date('2026-11-11') }, settlement: { option: 'Pay now', status: 'Paid' }, hoursActive: true })]);
      return queryChain;
    });
    jest.spyOn(ExtraHoursRequest, 'distinct').mockResolvedValue([ADVISOR_ID, OTHER_ADVISOR_ID]);
    // Student-ID search looks up students; the filter choices look up Advisors
    User.find.mockImplementation((query) => (query.studentId
      ? chain([{ _id: STUDENT_ID }])
      : chain([{ _id: ADVISOR_ID, fullName: 'Dr. Advisor' }, { _id: OTHER_ADVISOR_ID, fullName: 'Other Advisor' }])));
  });
  const list = (query = '', as = COORD_ID) => request(app).get(`/api/extra-hours-requests${query}`).set('Authorization', tokenFor(as));

  it('shows a pending cancellation in the original request history without changing its approval or settlement', async () => {
    ExtraHoursRequest.find.mockImplementation(() => chain([stored(), stored({
      _id: '64c000000000000000000002', decision: { status: 'Approved' },
      settlement: { option: 'Next installment', status: 'Deferred to Next Installment' },
    })]));
    FinancialReversalRequest.find.mockImplementation(() => chain([{
      request: '64c000000000000000000002', kind: 'Cancellation', status: 'Pending',
      student, reason: 'Please cancel this deferred charge', createdAt: new Date('2026-11-12T10:00:00Z'),
    }]));
    const res = await list();
    expect(res.statusCode).toBe(200);
    const original = res.body.requests.find((r) => r._id === '64c000000000000000000002');
    expect(original.decision.status).toBe('Approved');
    expect(original.settlement.status).toBe('Deferred to Next Installment');
    expect(original.history.at(-1)).toMatchObject({ action: 'Cancellation requested', note: 'Please cancel this deferred charge', by: { fullName: student.fullName } });
    expect(res.body.requests[0].history.some((entry) => entry.action === 'Cancellation requested')).toBe(false);
    expect(FinancialReversalRequest.find).toHaveBeenCalledWith({ request: { $in: ['64c000000000000000000001', '64c000000000000000000002'] }, status: 'Pending' });
  });

  it('lists every request with student, Advisor, courses and hours, eligibility, itemized cost, decision, settlement and submission date', async () => {
    const res = await list();
    expect(res.statusCode).toBe(200);
    expect(res.body.total).toBe(2);
    expect(lastFilter).toEqual({});
    expect(queryChain.sort).toHaveBeenCalledWith({ createdAt: -1 });
    expect(res.body.requests[0]).toEqual({
      _id: '64c000000000000000000001',
      code: 'EHR-ABC123',
      student: { _id: STUDENT_ID, fullName: 'Mariam Adel', studentId: '61-12345', email: 'mariam@student.guc.edu.eg', major: 'CS', currentSemester: 5 },
      advisor: { _id: ADVISOR_ID, fullName: 'Dr. Advisor', email: 'advisor@guc.edu.eg' },
      term: { _id: TERM_ID, name: 'Spring', academicYear: '2026/2027' },
      items: [
        { code: 'CSEN 501', name: 'Data Base I', creditHours: 2, repeated: true, pricePerHour: 1000, subtotal: 2000 },
        { code: 'CSEN 702', name: 'Microprocessors', creditHours: 1, repeated: false, pricePerHour: 800, subtotal: 800 },
      ],
      requestedHours: 3,
      totalCost: 2800,
      eligibility: { onProbation: false, graduatingWithinYear: false, standardAllowance: 30, currentHours: 28, maxAllowedHours: 33, passed: true, notes: ['Not on probation.'] },
      decision: { status: 'Pending', note: '', by: null, at: null },
      settlement: { option: null, status: null },
      hoursActive: false,
      submittedAt: '2026-11-10T09:00:00.000Z',
      history: [{ action: 'Submitted', by: { _id: ADVISOR_ID, fullName: 'Dr. Advisor', email: 'advisor@guc.edu.eg' }, note: 'Graduation', at: '2026-11-10T00:00:00.000Z' }],
    });
    expect(res.body.requests[1]).toMatchObject({
      decision: { status: 'Approved', note: 'OK', by: { fullName: 'Coordinator' } },
      settlement: { option: 'Pay now', status: 'Paid' },
      hoursActive: true,
    });
  });

  it('searches by student ID, including part of an ID and several comma-separated IDs (req 85)', async () => {
    const res = await list(`?search=${encodeURIComponent('61-12345, 2003')}`);
    expect(res.statusCode).toBe(200);
    expect(User.find).toHaveBeenCalledWith({ role: ROLES.ADVISING_STUDENT, studentId: { $in: [/61-12345/, /2003/] } });
    expect(lastFilter).toEqual({ $and: [{ student: { $in: [STUDENT_ID] } }] });
  });

  it('explains that the search is by student ID', async () => {
    const res = await list('?search=Mariam');
    expect(res.statusCode).toBe(400);
    expect(res.body.errors.search).toMatch(/digits and hyphen of a student ID/);
    expect(ExtraHoursRequest.find).not.toHaveBeenCalled();
  });

  it('filters by requesting Advisor, decision, settlement option and settlement status (req 86)', async () => {
    const res = await list(`?advisor=${ADVISOR_ID}&decision=Approved&settlementOption=${encodeURIComponent('Pay now')}&settlementStatus=Paid`);
    expect(res.statusCode).toBe(200);
    expect(lastFilter).toEqual({
      advisor: ADVISOR_ID, 'decision.status': 'Approved', 'settlement.option': 'Pay now', 'settlement.status': 'Paid',
    });
  });

  it('combines the filters with the student-ID search', async () => {
    await list(`?search=61-12345&decision=Pending&settlementStatus=${encodeURIComponent('Awaiting Payment Choice')}`);
    expect(lastFilter).toEqual({
      'decision.status': 'Pending',
      'settlement.status': 'Awaiting Payment Choice',
      $and: [{ student: { $in: [STUDENT_ID] } }],
    });
  });

  it('gives the filter choices, listing only Advisors who made requests', async () => {
    const res = await list();
    expect(User.find).toHaveBeenCalledWith({ _id: { $in: [ADVISOR_ID, OTHER_ADVISOR_ID] } });
    expect(res.body.filterOptions).toEqual({
      advisors: [{ _id: ADVISOR_ID, fullName: 'Dr. Advisor' }, { _id: OTHER_ADVISOR_ID, fullName: 'Other Advisor' }],
      decisions: ['Pending', 'Approved', 'Rejected', 'Withdrawn'],
      settlementOptions: ['Pay now', 'Next installment'],
      settlementStatuses: ['Awaiting Payment Choice', 'Paid', 'Deferred to Next Installment', 'Failed', 'Cancelled', 'Refunded'],
    });
  });

  it('rejects unknown filter values with a message for each filter', async () => {
    const res = await list('?advisor=someone&decision=Maybe&settlementOption=Cash&settlementStatus=Lost');
    expect(res.statusCode).toBe(400);
    expect(res.body.message).toBe('Please fix the highlighted filters');
    expect(res.body.errors).toEqual({
      advisor: 'Unknown Advisor',
      decision: 'Unknown decision',
      settlementOption: 'Unknown settlement option',
      settlementStatus: 'Unknown settlement status',
    });
    expect(ExtraHoursRequest.find).not.toHaveBeenCalled();
  });

  it('keeps Advisors to their own requests even with an Advisor filter', async () => {
    const res = await list(`?advisor=${OTHER_ADVISOR_ID}&decision=Rejected`, ADVISOR_ID);
    expect(lastFilter).toEqual({ advisor: ADVISOR_ID, 'decision.status': 'Rejected' });
    expect(res.body.filterOptions.advisors).toBeUndefined();
  });

  it('shows Advisors only the requests they made, optionally for one student', async () => {
    await list(`?student=${STUDENT_ID}`, ADVISOR_ID);
    expect(lastFilter).toEqual({ advisor: ADVISOR_ID, $and: [{ student: STUDENT_ID }] });
    expect((await list('?student=nope', ADVISOR_ID)).statusCode).toBe(400);
  });

  it('shows students only the requests made for them, without the Advisor\'s note to the Coordinator (req 95)', async () => {
    users[STUDENT_ID] = { ...student, isActive: true, tokenVersion: 0 };
    const res = await list(`?advisor=${OTHER_ADVISOR_ID}&decision=Approved`, STUDENT_ID);
    expect(res.statusCode).toBe(200);
    expect(lastFilter).toEqual({ student: STUDENT_ID, 'decision.status': 'Approved' });
    expect(res.body.filterOptions.advisors).toBeUndefined();
    expect(res.body.requests[0].history).toEqual([expect.objectContaining({ action: 'Submitted', note: '' })]);
    delete users[STUDENT_ID];
  });

  it('is not open to other roles', async () => {
    users.N1 = { _id: 'N1', role: ROLES.NORMAL_STUDENT, isActive: true, tokenVersion: 0 };
    expect((await list('', 'N1')).statusCode).toBe(403);
    delete users.N1;
  });

  describe('GET /api/extra-hours-requests/:id (reqs 84, 95)', () => {
    const open = (id, as = COORD_ID) => request(app).get(`/api/extra-hours-requests/${id}`).set('Authorization', tokenFor(as));
    let recordQuery;
    beforeEach(() => {
      jest.spyOn(ExtraHoursRequest, 'findById').mockImplementation((id) => chain(id === '64c000000000000000000001' ? stored({
        decision: { status: 'Approved', note: 'Approved for graduation', by: users[COORD_ID], at: new Date('2026-11-11') },
        settlement: { option: 'Pay now', status: 'Paid' },
        hoursActive: true,
        history: [
          { action: 'Submitted', by: users[ADVISOR_ID], note: 'Graduation', at: new Date('2026-11-10') },
          { action: 'Approved', by: users[COORD_ID], note: 'Approved for graduation', at: new Date('2026-11-11') },
          { action: 'Awaiting Payment Choice', note: 'The student can now pay now or add the amount to the next installment.', at: new Date('2026-11-11') },
          { action: 'Paid', by: users[STUDENT_ID], note: 'TXN-2', at: new Date('2026-11-12') },
        ],
      }) : null));
      jest.spyOn(FinancialRecord, 'find').mockImplementation((filter) => {
        recordQuery = filter;
        return chain([
          { _id: 'f1', reference: 'TXN-1', option: 'Pay now', method: 'Gateway', amount: 2800, status: 'Failed', failedAt: new Date('2026-11-12T08:00:00Z'), createdAt: new Date('2026-11-12T07:59:00Z') },
          { _id: 'f2', reference: 'TXN-2', option: 'Pay now', method: 'Gateway', amount: 2800, status: 'Paid', paidAt: new Date('2026-11-12T09:00:00Z'), createdAt: new Date('2026-11-12T08:58:00Z') },
        ]);
      });
    });

    it('returns one request with all its details, status history and its payments', async () => {
      const res = await open('64c000000000000000000001');
      expect(res.statusCode).toBe(200);
      expect(res.body.request).toMatchObject({
        code: 'EHR-ABC123', totalCost: 2800, eligibility: { passed: true },
        decision: { status: 'Approved', note: 'Approved for graduation' },
        settlement: { option: 'Pay now', status: 'Paid' },
      });
      expect(res.body.request.history.map((entry) => entry.action)).toEqual(['Submitted', 'Approved', 'Awaiting Payment Choice', 'Paid']);
      expect(res.body.request.history[0].note).toBe('Graduation');
      expect(recordQuery).toEqual({ request: '64c000000000000000000001' });
      expect(res.body.records).toEqual([
        { _id: 'f1', reference: 'TXN-1', option: 'Pay now', method: 'Gateway', amount: 2800, installment: null, status: 'Failed', relevantDate: '2026-11-12T08:00:00.000Z', reversal: null },
        { _id: 'f2', reference: 'TXN-2', option: 'Pay now', method: 'Gateway', amount: 2800, installment: null, status: 'Paid', relevantDate: '2026-11-12T09:00:00.000Z', reversal: null },
      ]);
    });

    it('lets the student open their own request, without the Advisor\'s note (req 95)', async () => {
      users[STUDENT_ID] = { ...student, isActive: true, tokenVersion: 0 };
      users.S2 = { _id: '507f191e810c19729de860ee', role: ROLES.ADVISING_STUDENT, isActive: true, tokenVersion: 0 };
      const own = await open('64c000000000000000000001', STUDENT_ID);
      expect(own.statusCode).toBe(200);
      expect(own.body.request.history[0]).toMatchObject({ action: 'Submitted', note: '' });
      expect(own.body.request.history[1]).toMatchObject({ action: 'Approved', note: 'Approved for graduation' });
      expect(own.body.records).toHaveLength(2);
      expect((await open('64c000000000000000000001', 'S2')).statusCode).toBe(404);
      delete users[STUDENT_ID];
      delete users.S2;
    });

    it('shows pending refund details to authorized viewers and stops showing them once answered', async () => {
      const reversal = { request: '64c000000000000000000001', kind: 'Refund', student,
        reason: 'Course is no longer needed', createdAt: new Date('2026-11-12T10:00:00Z') };
      FinancialReversalRequest.find.mockImplementation(() => chain([reversal]));
      users[STUDENT_ID] = { ...student, isActive: true, tokenVersion: 0 };
      for (const as of [COORD_ID, ADVISOR_ID, STUDENT_ID]) {
        const res = await open('64c000000000000000000001', as);
        expect(res.statusCode).toBe(200);
        expect(res.body.request.history.at(-1)).toMatchObject({ action: 'Refund requested', note: reversal.reason });
        expect(res.body.request.decision.status).toBe('Approved');
      }
      FinancialReversalRequest.find.mockImplementation(() => chain([]));
      const answered = await open('64c000000000000000000001');
      expect(answered.body.request.history.some((entry) => entry.action === 'Refund requested')).toBe(false);
      FinancialReversalRequest.find.mockClear();
      expect((await open('64c000000000000000000001', OTHER_ADVISOR_ID)).statusCode).toBe(404);
      expect(FinancialReversalRequest.find).not.toHaveBeenCalled();
      delete users[STUDENT_ID];
    });

    it('answers 404 for unknown ids and for requests made by another Advisor', async () => {
      expect((await open('64c000000000000000000009')).statusCode).toBe(404);
      expect((await open('not-an-id')).statusCode).toBe(404);
      expect((await open('64c000000000000000000001', OTHER_ADVISOR_ID)).statusCode).toBe(404);
      expect((await open('64c000000000000000000001', ADVISOR_ID)).statusCode).toBe(200);
    });
  });
});

// Req 87 - the Coordinator approves or rejects a pending request with a response note.
describe('POST /api/extra-hours-requests/:id/decision (req 87)', () => {
  const REQ_ID = '64c0000000000000000000aa';
  let pending;
  let lastUpdate;
  beforeEach(() => {
    pending = {
      _id: REQ_ID, code: 'EHR-ABC123', student: STUDENT_ID, advisor: ADVISOR_ID, term: TERM_ID,
      items: [{ code: 'CSEN 702', name: 'Microprocessors', creditHours: 2, repeated: false, pricePerHour: 800, subtotal: 1600 }],
      requestedHours: 2, totalCost: 1600, hoursActive: false,
      decision: { status: 'Pending' }, settlement: { option: null, status: null },
      history: [{ action: 'Submitted', by: ADVISOR_ID, at: new Date('2026-11-10') }],
      createdAt: new Date('2026-11-10'),
    };
    // The request itself is one of the student's requests for the term
    context.extraRequests = [pending];
    lastUpdate = null;
    jest.spyOn(ExtraHoursRequest, 'findById').mockImplementation((id) => chain(id === REQ_ID ? pending : null));
    jest.spyOn(ExtraHoursRequest, 'findOneAndUpdate').mockImplementation((filter, update, options) => {
      lastUpdate = { filter, update, options };
      const pushed = update.$push.history.$each || [update.$push.history];
      return chain({
        ...pending,
        ...update.$set,
        student, advisor: users[ADVISOR_ID], term,
        history: [...pending.history, ...pushed],
      });
    });
    jest.spyOn(AdvisingScheduleDraft, 'updateOne').mockResolvedValue({});
    notifyExtraHoursDecision.mockClear();
    recordWorkflowAction.mockClear();
  });
  const decide = (body, as = COORD_ID, id = REQ_ID) => request(app)
    .post(`/api/extra-hours-requests/${id}/decision`)
    .set('Authorization', tokenFor(as))
    .send(body);

  it('approves: confirms eligibility, waits for the payment choice and does not activate the hours', async () => {
    const res = await decide({ decision: 'Approved', note: '  Approved for graduation  ' });

    expect(res.statusCode).toBe(200);
    expect(res.body.message).toBe('EHR-ABC123 approved. Mariam Adel can now choose how to pay; the extra hours are added after payment or deferral.');
    expect(lastUpdate.filter).toEqual({ _id: REQ_ID, 'decision.status': 'Pending' });
    expect(lastUpdate.options).toEqual({ new: true, runValidators: true });
    const { $set, $push } = lastUpdate.update;
    expect($set.decision).toMatchObject({ status: 'Approved', note: 'Approved for graduation' });
    expect(String($set.decision.by)).toBe(COORD_ID);
    expect($set.settlement).toEqual({ option: null, status: 'Awaiting Payment Choice' });
    // This request is not counted twice: 30 allowed + 0 others + 2 requested = 32 of 33
    expect($set.eligibility).toMatchObject({ passed: true, maxAllowedHours: 33 });
    expect($set.eligibility.notes).toContain('30 allowed + 0 already approved or requested + 2 in this request = 32 of 33 hours.');
    expect($push.history.$each.map((entry) => entry.action)).toEqual(['Approved', 'Awaiting Payment Choice']);
    // Approval alone never activates the hours or touches the schedule
    expect($set.hoursActive).toBeUndefined();
    // The only draft change allowed is approving a pending bachelor project (req 60); no hours or courses are added.
    for (const [, update] of AdvisingScheduleDraft.updateOne.mock.calls) {
      expect(update).toEqual({ $set: expect.objectContaining({ 'bachelorProject.approvalStatus': 'Approved' }) });
    }

    expect(res.body.request).toMatchObject({
      decision: { status: 'Approved', note: 'Approved for graduation' },
      settlement: { option: null, status: 'Awaiting Payment Choice' },
      hoursActive: false,
    });
    expect(recordWorkflowAction).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ _id: STUDENT_ID }), 'approval', 'Approved');
    expect(notifyExtraHoursDecision).toHaveBeenCalledWith(
      expect.objectContaining({ _id: STUDENT_ID, role: ROLES.ADVISING_STUDENT }),
      { requestedHours: 2, decision: 'Approved', note: 'Approved for graduation' }
    );
  });

  it('rejects with the response note and leaves the settlement empty', async () => {
    const res = await decide({ decision: 'Rejected', note: 'Take it next term' });
    expect(res.statusCode).toBe(200);
    expect(res.body.message).toBe('EHR-ABC123 rejected.');
    expect(lastUpdate.update.$set).toEqual({ decision: expect.objectContaining({ status: 'Rejected', note: 'Take it next term' }) });
    expect(lastUpdate.update.$push.history).toMatchObject({ action: 'Rejected', note: 'Take it next term' });
    expect(notifyExtraHoursDecision).toHaveBeenCalledWith(expect.anything(), { requestedHours: 2, decision: 'Rejected', note: 'Take it next term' });
  });

  it('needs a decision and a response note', async () => {
    const res = await decide({ decision: 'Maybe', note: '   ' });
    expect(res.statusCode).toBe(400);
    expect(res.body.errors).toEqual({ decision: 'Choose Approve or Reject', note: 'Write a response note for the Advisor and the student' });
    expect((await decide({ decision: 'Rejected', note: 'x'.repeat(1001) })).body.errors.note).toMatch(/under 1000 characters/);
    expect(ExtraHoursRequest.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('only decides pending requests', async () => {
    pending.decision = { status: 'Approved' };
    const approved = await decide({ decision: 'Rejected', note: 'Changed my mind' });
    expect(approved.statusCode).toBe(409);
    expect(approved.body.message).toBe('This request was already approved');
    pending.decision = { status: 'Withdrawn' };
    expect((await decide({ decision: 'Approved', note: 'OK' })).body.message).toBe('This request was withdrawn by the Advisor and can no longer be decided');
    expect((await decide({ decision: 'Approved', note: 'OK' }, COORD_ID, '64c0000000000000000000ff')).statusCode).toBe(404);
  });

  it('checks the rules again before approving', async () => {
    context.onProbation = true;
    context.allowance = 23;
    const probation = await decide({ decision: 'Approved', note: 'OK' });
    expect(probation.statusCode).toBe(409);
    expect(probation.body.message).toBe('This request cannot be approved: Probation students cannot receive extra hours.');

    context.onProbation = false;
    context.allowance = 30;
    context.extraRequests = [pending, { _id: 'other', code: 'EHR-OTHER', requestedHours: 2, decision: { status: 'Approved' }, settlement: { status: 'Awaiting Payment Choice' }, items: [] }];
    const overMax = await decide({ decision: 'Approved', note: 'OK' });
    expect(overMax.statusCode).toBe(409);
    expect(overMax.body.message).toMatch(/34 credit hours, above the 33-hour maximum/);

    context.extraRequests = [pending];
    draft.courses.push({ courseCode: 'CSEN 702', creditHours: 5 });
    const inDraft = await decide({ decision: 'Approved', note: 'OK' });
    expect(inDraft.body.message).toBe('This request cannot be approved: CSEN 702 is now in the draft schedule or can no longer be taken this term.');
    expect(ExtraHoursRequest.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('can still reject a request that no longer passes the rules', async () => {
    context.onProbation = true;
    context.allowance = 23;
    expect((await decide({ decision: 'Rejected', note: 'Student is on probation now' })).statusCode).toBe(200);
  });

  it('does not decide twice when another Coordinator decided first', async () => {
    ExtraHoursRequest.findOneAndUpdate.mockImplementation(() => chain(null));
    const res = await decide({ decision: 'Approved', note: 'OK' });
    expect(res.statusCode).toBe(409);
    expect(res.body.message).toMatch(/decided by someone else just now/);
    expect(notifyExtraHoursDecision).not.toHaveBeenCalled();
  });

  it('keeps the decision when the notification fails', async () => {
    notifyExtraHoursDecision.mockRejectedValueOnce(new Error('mail down'));
    jest.spyOn(console, 'error').mockImplementation(() => {});
    expect((await decide({ decision: 'Rejected', note: 'No' })).statusCode).toBe(200);
  });

  it('is only for Coordinators', async () => {
    expect((await decide({ decision: 'Approved', note: 'OK' }, ADVISOR_ID)).statusCode).toBe(403);
    expect(ExtraHoursRequest.findOneAndUpdate).not.toHaveBeenCalled();
  });
});
