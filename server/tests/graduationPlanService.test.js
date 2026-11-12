const { buildGraduationPlan, futureTerms, GraduationPlanError } = require('../src/services/graduationPlanService');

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
