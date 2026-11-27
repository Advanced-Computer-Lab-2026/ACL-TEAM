const {
  buildGraduationPlan,
  buildPlanWithUnassignedFailedCourse,
  futureTerms,
  GraduationPlanError,
  reassignGraduationPlan,
} = require('../src/services/graduationPlanService');

const currentTerm = {
  name: 'Winter',
  academicYear: '2026/2027',
  termStart: new Date('2026-09-01T00:00:00.000Z'),
  termEnd: new Date('2027-01-31T23:59:59.999Z'),
};

const course = (code, creditHours, offeringSeason, prerequisites = []) => ({
  code,
  name: `${code} course`,
  creditHours,
  offeringSeason,
  prerequisites,
});

describe('graduation plan service', () => {
  it('starts after the active term and sequences the next academic seasons', () => {
    expect(futureTerms([currentTerm], new Date('2026-11-12T00:00:00.000Z'), 4).map(({ name, academicYear }) => (
      `${name} ${academicYear}`
    ))).toEqual([
      'Spring 2026/2027',
      'Summer 2026/2027',
      'Winter 2027/2028',
      'Spring 2027/2028',
    ]);
  });

  it('assigns every course to an offered term within the credit limit and orders prerequisites', () => {
    const courses = [
      course('CSEN 101', 4, ['Spring']),
      course('CSEN 201', 4, ['Winter'], ['CSEN 101']),
      course('CSEN 301', 2, ['Summer'], ['CSEN 201']),
    ];
    const terms = futureTerms([currentTerm], new Date('2026-11-12T00:00:00.000Z'), 5);
    const plan = buildGraduationPlan({
      remainingCourses: courses,
      catalogCourses: courses,
      terms,
      baseCreditHourLimit: 6,
    });

    const assignments = plan.terms.flatMap((term, termIndex) =>
      term.courses.map((planned) => ({ code: planned.code, termIndex, term }))
    );
    expect(assignments.map(({ code }) => code).sort()).toEqual(['CSEN 101', 'CSEN 201', 'CSEN 301']);
    expect(assignments.find(({ code }) => code === 'CSEN 101').term.name).toBe('Spring');
    expect(assignments.find(({ code }) => code === 'CSEN 201').term.name).toBe('Winter');
    expect(assignments.find(({ code }) => code === 'CSEN 301').term.name).toBe('Summer');
    expect(assignments.find(({ code }) => code === 'CSEN 101').termIndex)
      .toBeLessThan(assignments.find(({ code }) => code === 'CSEN 201').termIndex);
    expect(assignments.find(({ code }) => code === 'CSEN 201').termIndex)
      .toBeLessThan(assignments.find(({ code }) => code === 'CSEN 301').termIndex);
    expect(plan.terms.every((term) => term.creditHours <= term.creditHourLimit)).toBe(true);
  });

  it('treats a passed exit exam as the single covered failed course', () => {
    const failed = course('CSEN 201', 4, ['Spring']);
    const plan = buildGraduationPlan({
      remainingCourses: [failed],
      catalogCourses: [failed],
      terms: futureTerms([currentTerm], new Date('2026-11-12T00:00:00.000Z'), 3),
      baseCreditHourLimit: 21,
      exitExamSubstitution: { courseCode: 'CSEN 201', decision: 'Passed' },
    });

    expect(plan.remainingCourseCount).toBe(0);
    expect(plan.terms).toEqual([]);
    expect(plan.exitExamSubstitution.courseCode).toBe('CSEN 201');
  });

  it('keeps a sole unplaceable failed course unassigned for an exit-exam request', () => {
    const failed = course('CSEN 201', 4, []);
    const plan = buildPlanWithUnassignedFailedCourse({
      remainingCourses: [failed],
      failedCourses: [{ code: failed.code, name: failed.name }],
      catalogCourses: [failed],
      completedCodes: [],
      currentCodes: [],
      terms: futureTerms([currentTerm], new Date('2026-11-12T00:00:00.000Z'), 3),
      baseCreditHourLimit: 21,
    });

    expect(plan.remainingCourseCount).toBe(1);
    expect(plan.terms.map(({ name }) => name)).toEqual(['Spring', 'Summer', 'Winter']);
    expect(plan.unassignedCourses).toEqual([{
      code: 'CSEN 201',
      name: 'CSEN 201 course',
      reason: 'No offering season is configured for CSEN 201.',
      creditHours: 4,
      prerequisites: [],
      offeringSeasons: [],
    }]);
  });

  it('allows an unassigned course to be scheduled into a valid term after a request is rejected', () => {
    const failed = course('CSEN 201', 4, ['Summer']);
    const plan = {
      terms: [
        {
          name: 'Spring',
          academicYear: '2026/2027',
          creditHourLimit: 6,
          creditHours: 0,
          courses: [],
        },
        {
          name: 'Summer',
          academicYear: '2026/2027',
          creditHourLimit: 6,
          creditHours: 0,
          courses: [],
        },
        {
          name: 'Winter',
          academicYear: '2027/2028',
          creditHourLimit: 6,
          creditHours: 0,
          courses: [],
        },
      ],
      unassignedCourses: [{
        code: failed.code,
        name: failed.name,
        reason: 'No room remained in the original terms.',
        creditHours: failed.creditHours,
        prerequisites: failed.prerequisites,
        offeringSeasons: failed.offeringSeason,
      }],
    };

    const revised = reassignGraduationPlan({
      plan,
      catalogCourses: [failed],
      assignments: [{ courseCode: 'CSEN 201', termKey: '2026/2027:Summer' }],
    });

    expect(revised.unassignedCourses).toEqual([]);
    expect(revised.terms.find((term) => term.name === 'Summer').courses).toEqual([
      expect.objectContaining({ code: 'CSEN 201', creditHours: 4 }),
    ]);
    expect(revised.remainingCourseCount).toBe(1);
    expect(revised.totalCreditHours).toBe(4);
  });

  it('saves an unfinished draft, leaving courses without a term unassigned (req 106)', () => {
    const intro = course('CSEN 101', 4, ['Spring']);
    const advanced = course('CSEN 201', 4, ['Summer'], ['CSEN 101']);
    const unassigned = (item) => ({
      code: item.code, name: item.name, reason: '', creditHours: item.creditHours,
      prerequisites: item.prerequisites, offeringSeasons: item.offeringSeason,
    });
    const plan = {
      terms: [
        { name: 'Spring', academicYear: '2026/2027', creditHourLimit: 6, creditHours: 0, courses: [] },
        { name: 'Summer', academicYear: '2026/2027', creditHourLimit: 6, creditHours: 0, courses: [] },
      ],
      unassignedCourses: [unassigned(intro), unassigned(advanced)],
    };

    const revised = reassignGraduationPlan({
      plan,
      catalogCourses: [intro, advanced],
      assignments: [
        { courseCode: 'CSEN 101', termKey: '2026/2027:Spring' },
        { courseCode: 'CSEN 201', termKey: '' },
      ],
    });

    expect(revised.terms[0].courses.map(({ code }) => code)).toEqual(['CSEN 101']);
    expect(revised.unassignedCourses.map(({ code }) => code)).toEqual(['CSEN 201']);
    expect(revised.totalCreditHours).toBe(4);
    expect(revised.remainingCourseCount).toBe(2);
    expect(() => reassignGraduationPlan({
      plan,
      catalogCourses: [intro, advanced],
      assignments: [{ courseCode: 'CSEN 101', termKey: '2030/2031:Spring' }],
    })).toThrow('Choose a valid planned term for CSEN 101.');
  });

  it('keeps an approved exit-exam substitution unassigned while editing other course terms', () => {
    const planned = course('CSEN 101', 4, ['Spring']);
    const plan = {
      terms: [{
        name: 'Spring',
        academicYear: '2027/2028',
        creditHourLimit: 6,
        creditHours: 4,
        courses: [planned],
      }],
      unassignedCourses: [{
        code: 'CSEN 201',
        name: 'Advanced',
        reason: 'Approved exit exam.',
        creditHours: 3,
      }],
      exitExamSubstitution: { courseCode: 'CSEN 201', decision: 'Approved' },
      remainingCourseCount: 2,
    };

    const revised = reassignGraduationPlan({
      plan,
      catalogCourses: [planned],
      assignments: [{ courseCode: 'CSEN 101', termKey: '2027/2028:Spring' }],
    });

    expect(revised.unassignedCourses).toEqual(plan.unassignedCourses);
    expect(revised.remainingCourseCount).toBe(2);
    expect(revised.exitExamSubstitution).toEqual(plan.exitExamSubstitution);
  });

  it('reports unmet prerequisites instead of saving an incomplete plan', () => {
    const dependent = course('CSEN 201', 4, ['Spring'], ['CSEN 101']);
    expect(() => buildGraduationPlan({
      remainingCourses: [dependent],
      catalogCourses: [dependent],
      terms: futureTerms([currentTerm], new Date('2026-11-12T00:00:00.000Z'), 3),
      baseCreditHourLimit: 21,
    })).toThrow(GraduationPlanError);
  });

  it('does not place a course above the allowed credit-hour cap', () => {
    const largeCourse = course('BACH 800', 15, ['Spring']);
    expect(() => buildGraduationPlan({
      remainingCourses: [largeCourse],
      catalogCourses: [largeCourse],
      terms: futureTerms([currentTerm], new Date('2026-11-12T00:00:00.000Z'), 3),
      baseCreditHourLimit: 12,
    })).toThrow('exceeds the student\'s approved term credit-hour limit');
  });

  it('moves planned courses only after their prerequisites and recalculates term hours', () => {
    const plan = {
      terms: [
        {
          name: 'Spring',
          academicYear: '2026/2027',
          creditHourLimit: 6,
          creditHours: 4,
          courses: [{
            code: 'CSEN 101',
            name: 'CSEN 101 course',
            creditHours: 4,
            prerequisites: [],
            conditionalPrerequisites: [],
            offeringSeasons: ['Spring'],
          }],
        },
        {
          name: 'Winter',
          academicYear: '2027/2028',
          creditHourLimit: 6,
          creditHours: 4,
          courses: [{
            code: 'CSEN 201',
            name: 'CSEN 201 course',
            creditHours: 4,
            prerequisites: ['CSEN 101'],
            conditionalPrerequisites: [],
            offeringSeasons: ['Winter'],
          }],
        },
        {
          name: 'Winter',
          academicYear: '2028/2029',
          creditHourLimit: 6,
          creditHours: 0,
          courses: [],
        },
      ],
      totalCreditHours: 8,
      remainingCourseCount: 2,
    };
    const catalogCourses = [
      course('CSEN 101', 4, ['Spring']),
      course('CSEN 201', 4, ['Winter'], ['CSEN 101']),
    ];

    const revised = reassignGraduationPlan({
      plan,
      catalogCourses,
      assignments: [
        { courseCode: 'CSEN 101', termKey: '2026/2027:Spring' },
        { courseCode: 'CSEN 201', termKey: '2028/2029:Winter' },
      ],
    });

    expect(revised.terms.map((term) => term.courses.map((item) => item.code))).toEqual([
      ['CSEN 101'],
      [],
      ['CSEN 201'],
    ]);
  });

  it('rejects placing a prerequisite in the same or later term than its dependent course', () => {
    const plan = {
      terms: [
        {
          name: 'Spring',
          academicYear: '2026/2027',
          creditHourLimit: 6,
          creditHours: 4,
          courses: [{
            code: 'CSEN 101',
            name: 'CSEN 101 course',
            creditHours: 4,
            prerequisites: [],
            offeringSeasons: ['Spring'],
          }],
        },
        {
          name: 'Winter',
          academicYear: '2027/2028',
          creditHourLimit: 6,
          creditHours: 4,
          courses: [{
            code: 'CSEN 201',
            name: 'CSEN 201 course',
            creditHours: 4,
            prerequisites: ['CSEN 101'],
            offeringSeasons: ['Winter'],
          }],
        },
      ],
    };

    expect(() => reassignGraduationPlan({
      plan,
      catalogCourses: [
        course('CSEN 101', 4, ['Spring', 'Winter']),
        course('CSEN 201', 4, ['Spring', 'Winter'], ['CSEN 101']),
      ],
      assignments: [
        { courseCode: 'CSEN 101', termKey: '2027/2028:Winter' },
        { courseCode: 'CSEN 201', termKey: '2026/2027:Spring' },
      ],
    })).toThrow('CSEN 201 must be scheduled after its prerequisite CSEN 101.');
  });

  it('rejects manual assignments that exceed term credit limits or violate course offerings', () => {
    const plan = {
      terms: [
        {
          name: 'Spring',
          academicYear: '2026/2027',
          creditHourLimit: 6,
          creditHours: 4,
          courses: [
            { code: 'CSEN 101', name: 'Intro', creditHours: 4, prerequisites: [], offeringSeasons: ['Spring'] },
            { code: 'CSEN 102', name: 'Basics', creditHours: 4, prerequisites: [], offeringSeasons: ['Spring'] },
          ],
        },
      ],
    };
    const catalogCourses = [
      course('CSEN 101', 4, ['Spring']),
      course('CSEN 102', 4, ['Spring']),
    ];

    expect(() => reassignGraduationPlan({
      plan,
      catalogCourses,
      assignments: [
        { courseCode: 'CSEN 101', termKey: '2026/2027:Spring' },
        { courseCode: 'CSEN 102', termKey: '2026/2027:Spring' },
      ],
    })).toThrow('Spring 2026/2027 exceeds its 6-credit limit.');

    expect(() => reassignGraduationPlan({
      plan: { ...plan, terms: plan.terms.map((term) => ({ ...term, creditHourLimit: 10 })) },
      catalogCourses: [course('CSEN 101', 4, ['Winter']), catalogCourses[1]],
      assignments: [
        { courseCode: 'CSEN 101', termKey: '2026/2027:Spring' },
        { courseCode: 'CSEN 102', termKey: '2026/2027:Spring' },
      ],
    })).toThrow('CSEN 101 is not offered in Spring.');
  });

  it('plans the assigned students’ audited remaining CS courses without exceeding probation limits', () => {
    const salmaCourses = [
      course('BACH 800', 15, ['Spring']),
      course('CSEN 1001', 4, ['Spring']),
      course('CSEN 1002', 4, ['Spring']),
      course('CSEN 1003', 4, ['Spring'], ['CSEN 502']),
      course('CSEN 901', 4, ['Winter'], ['CSEN 301']),
      course('CSEN 903', 4, ['Winter']),
      course('DMET 901', 4, ['Winter'], ['DMET 502']),
      course('HUMA 1001', 4, ['Spring']),
      course('PHYSp 301', 2, ['Winter']),
      course('SEMN 1001', 2, ['Spring']),
    ];
    const terms = futureTerms([currentTerm], new Date('2026-11-12T00:00:00.000Z'));
    const salmaPlan = buildGraduationPlan({
      remainingCourses: salmaCourses,
      catalogCourses: salmaCourses,
      completedCodes: ['CSEN 502', 'CSEN 301'],
      currentCodes: ['DMET 502'],
      terms,
      baseCreditHourLimit: 21,
    });

    expect(salmaPlan.remainingCourseCount).toBe(10);
    expect(salmaPlan.totalCreditHours).toBe(47);
    expect(salmaPlan.terms.every((term) => term.creditHours <= 21)).toBe(true);
    expect(salmaPlan.terms.flatMap((term) => term.courses.map((planned) => planned.code)).sort())
      .toEqual(salmaCourses.map(({ code }) => code).sort());
    expect(salmaPlan.terms.flatMap((term) => term.courses)
      .find((planned) => planned.code === 'DMET 901').conditionalPrerequisites).toEqual(['DMET 502']);

    const karimCourses = [
      course('CSEN 701', 5, ['Winter']),
      course('EDPT 201', 3, ['Winter']),
    ];
    const karimPlan = buildGraduationPlan({
      remainingCourses: karimCourses,
      catalogCourses: karimCourses,
      terms,
      baseCreditHourLimit: 18,
    });
    expect(karimPlan.remainingCourseCount).toBe(2);
    expect(karimPlan.totalCreditHours).toBe(8);
    expect(karimPlan.terms.map(({ name, academicYear }) => `${name} ${academicYear}`))
      .toEqual(['Winter 2027/2028']);
  });
});
