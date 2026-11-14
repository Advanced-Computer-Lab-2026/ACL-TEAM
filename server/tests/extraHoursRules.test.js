const {
  isLiveRequest, committedExtraHours, maxAllowedHours, checkEligibility, storedEligibility,
  requestableCourses, validateItems,
} = require('../src/utils/extraHoursRules');

// Req 83 - eligibility rules and the courses an Advisor may request extra hours for.

const request = (over = {}) => ({
  code: 'EHR-1', requestedHours: 2, hoursActive: false,
  decision: { status: 'Pending' }, settlement: { status: null }, items: [{ code: 'CSEN 702' }], ...over,
});

describe('live requests and committed extra hours', () => {
  it('counts pending and approved requests, but not rejected, withdrawn, cancelled or refunded ones', () => {
    expect(isLiveRequest(request())).toBe(true);
    expect(isLiveRequest(request({ decision: { status: 'Approved' }, settlement: { status: 'Awaiting Payment Choice' } }))).toBe(true);
    expect(isLiveRequest(request({ decision: { status: 'Rejected' } }))).toBe(false);
    expect(isLiveRequest(request({ decision: { status: 'Withdrawn' } }))).toBe(false);
    expect(isLiveRequest(request({ decision: { status: 'Approved' }, settlement: { status: 'Refunded' } }))).toBe(false);
    expect(isLiveRequest(request({ decision: { status: 'Approved' }, settlement: { status: 'Cancelled' } }))).toBe(false);
  });

  it('adds waiting requests on top of the hours already active on the draft without counting settled ones twice', () => {
    const paid = request({ requestedHours: 3, hoursActive: true, decision: { status: 'Approved' }, settlement: { status: 'Paid' } });
    const waiting = request({ requestedHours: 2 });
    const rejected = request({ requestedHours: 5, decision: { status: 'Rejected' } });
    expect(committedExtraHours([paid, waiting, rejected], 3)).toBe(5);
    expect(committedExtraHours([paid, waiting], 0)).toBe(5);
    expect(committedExtraHours([], 4)).toBe(4);
    expect(committedExtraHours()).toBe(0);
  });
});

describe('maximum hours', () => {
  it('allows 3 hours above the standard allowance unless the student graduates within one year', () => {
    expect(maxAllowedHours(30, false)).toBe(33);
    expect(maxAllowedHours(24, false)).toBe(27);
    expect(maxAllowedHours(28, true)).toBe(34);
  });

  it('never goes above 34 hours', () => {
    expect(maxAllowedHours(34, false)).toBe(34);
    expect(maxAllowedHours(34, true)).toBe(34);
  });

  it('has no maximum when the semester has no standard allowance', () => {
    expect(maxAllowedHours(null, true)).toBeNull();
  });
});

describe('checkEligibility (req 83)', () => {
  const base = { standardAllowance: 30, allowance: 30, onProbation: false, graduatingWithinYear: false, currentHours: 28 };

  it('passes a request that stays within 3 hours above the allowance and records the checks', () => {
    const check = checkEligibility({ ...base, requestedHours: 3 });
    expect(check).toMatchObject({ passed: true, maxAllowedHours: 33, totalHours: 33, availableHours: 3, problems: [] });
    expect(check.notes).toEqual([
      'Not on probation.',
      'Does not graduate within one year: at most 3 hours above the standard allowance of 30 (33 hours).',
      '30 allowed + 0 already approved or requested + 3 in this request = 33 of 33 hours.',
    ]);
  });

  it('blocks a student who does not graduate within one year from going 4 hours above the allowance', () => {
    const check = checkEligibility({ ...base, requestedHours: 4 });
    expect(check.passed).toBe(false);
    expect(check.problems).toEqual(['This request would raise the limit to 34 credit hours, above the 33-hour maximum.']);
  });

  it('lets a student graduating within one year go up to 34 hours, but not beyond', () => {
    expect(checkEligibility({ ...base, graduatingWithinYear: true, requestedHours: 4 }).passed).toBe(true);
    const over = checkEligibility({ ...base, graduatingWithinYear: true, requestedHours: 5 });
    expect(over.passed).toBe(false);
    expect(over.problems[0]).toMatch(/35 credit hours, above the 34-hour maximum/);
  });

  it('counts hours already approved or requested for the term', () => {
    const check = checkEligibility({ ...base, committedHours: 2, requestedHours: 2 });
    expect(check.passed).toBe(false);
    expect(check.availableHours).toBe(1);
  });

  it('blocks every request for a probation student', () => {
    const check = checkEligibility({ ...base, allowance: 23, onProbation: true, requestedHours: 1 });
    expect(check.passed).toBe(false);
    expect(check.availableHours).toBe(0);
    expect(check.problems).toEqual(['Probation students cannot receive extra hours.']);
    expect(check.notes[0]).toMatch(/On probation/);
  });

  it('leaves no extra hours for semesters 3-4, whose allowance is already 34', () => {
    const check = checkEligibility({ ...base, standardAllowance: 34, allowance: 34, requestedHours: 1 });
    expect(check.availableHours).toBe(0);
    expect(check.passed).toBe(false);
  });

  it('cannot calculate extra hours without a standard allowance', () => {
    const check = checkEligibility({ ...base, standardAllowance: null, allowance: null, requestedHours: 1 });
    expect(check.passed).toBe(false);
    expect(check.problems[0]).toMatch(/No standard credit-hour allowance/);
  });

  it('stores only the fields the request model keeps', () => {
    expect(Object.keys(storedEligibility(checkEligibility({ ...base, requestedHours: 1 }))).sort())
      .toEqual(['currentHours', 'graduatingWithinYear', 'maxAllowedHours', 'notes', 'onProbation', 'passed', 'standardAllowance']);
  });
});

describe('requestableCourses', () => {
  const catalog = new Map([
    ['CSEN 501', { _id: 'c1', code: 'CSEN 501', type: 'core', creditHours: 6 }],
    ['CSEN 702', { _id: 'c2', code: 'CSEN 702', type: 'core', creditHours: 5 }],
    ['MNGT 601', { _id: 'c3', code: 'MNGT 601', type: 'huma', creditHours: 2 }],
    ['DMET 502', { _id: 'c4', code: 'DMET 502', type: 'core', creditHours: 6 }],
    ['CSEN 603', { _id: 'c5', code: 'CSEN 603', type: 'core', creditHours: 4 }],
  ]);
  const context = {
    courseByCode: catalog,
    mandatory: [
      { code: 'CSEN 501', name: 'Data Base I', status: 'failed', category: 'core', offeredInTerm: true },
      { code: 'DMET 502', name: 'Computer Graphics', status: 'unattended', category: 'core', offeredInTerm: false },
    ],
    eligible: [
      { code: 'CSEN 702', name: 'Microprocessors', category: 'core', creditHours: 5 },
      { code: 'MNGT 601', name: 'Introduction to Management', category: 'huma', creditHours: 2 },
      { code: 'CSEN 603', name: 'Software Engineering', category: 'core', creditHours: 4 },
    ],
    // MNGT 601 was failed before; a removal was approved, so it is no longer mandatory
    registrations: [{ academicResult: 'failed', offering: { course: { code: 'MNGT 601' } } }],
  };
  const draft = { courses: [{ courseCode: 'CSEN 603' }] };

  it('lists offered mandatory and eligible courses that are not in the draft, with their price per hour', () => {
    const courses = requestableCourses(context, draft, [request({ code: 'EHR-7', items: [{ code: 'CSEN 702' }] })]);
    expect(courses.map((c) => [c.code, c.mandatory, c.repeated, c.pricePerHour, c.creditHours, c.requestedIn])).toEqual([
      ['CSEN 501', true, true, 1000, 6, null],
      ['CSEN 702', false, false, 800, 5, 'EHR-7'],
      ['MNGT 601', false, true, 1000, 2, null],
    ]);
    expect(courses[0].courseId).toBe('c1');
  });

  it('ignores courses in requests that are no longer live', () => {
    const courses = requestableCourses(context, draft, [request({ items: [{ code: 'CSEN 702' }], decision: { status: 'Rejected' } })]);
    expect(courses.find((c) => c.code === 'CSEN 702').requestedIn).toBeNull();
  });
});

describe('validateItems', () => {
  const courses = [
    { courseId: 'c1', code: 'CSEN 501', name: 'Data Base I', creditHours: 6, repeated: true, requestedIn: null },
    { courseId: 'c2', code: 'CSEN 702', name: 'Microprocessors', creditHours: 5, repeated: false, requestedIn: null },
    { courseId: 'c3', code: 'MNGT 601', name: 'Introduction to Management', creditHours: 2, repeated: true, requestedIn: 'EHR-7' },
  ];

  it('turns the chosen courses and hours into request items', () => {
    const { items, errors } = validateItems([{ courseCode: 'CSEN 501', hours: 2 }, { courseCode: ' CSEN 702 ', hours: 1 }], courses);
    expect(errors).toEqual({});
    expect(items).toEqual([
      { course: 'c1', code: 'CSEN 501', name: 'Data Base I', creditHours: 2, repeated: true },
      { course: 'c2', code: 'CSEN 702', name: 'Microprocessors', creditHours: 1, repeated: false },
    ]);
  });

  it('needs at least one course', () => {
    expect(validateItems([], courses).errors).toEqual({ items: 'Choose at least one course and the extra hours it needs' });
    expect(validateItems(undefined, courses).errors).toHaveProperty('items');
  });

  it('rejects hours outside 1 to the course credit hours, unknown, repeated and already requested courses', () => {
    const { items, errors } = validateItems([
      { courseCode: 'CSEN 501', hours: 7 },
      { courseCode: 'CSEN 702', hours: 1.5 },
      { courseCode: 'MNGT 601', hours: 1 },
      { courseCode: 'PHYS 101', hours: 1 },
    ], courses);
    expect(items).toEqual([]);
    expect(errors).toEqual({
      'CSEN 501': 'Request a whole number of hours from 1 to 6 for CSEN 501',
      'CSEN 702': 'Request a whole number of hours from 1 to 5 for CSEN 702',
      'MNGT 601': 'MNGT 601 is already in extra-hours request EHR-7',
      'PHYS 101': 'PHYS 101 cannot be requested for this student in this term',
    });
    expect(validateItems([{ courseCode: 'CSEN 501', hours: 1 }, { courseCode: 'CSEN 501', hours: 1 }], courses).errors)
      .toEqual({ 'CSEN 501': 'CSEN 501 is listed more than once' });
    expect(validateItems([{ courseCode: 'CSEN 501', hours: 0 }], courses).errors).toHaveProperty(['CSEN 501']);
  });
});
