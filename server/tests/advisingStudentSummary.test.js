const {
  calculateCreditHourAllowances,
  deriveAdvisingReason,
  isBachelorProjectEligible,
  buildAdvisingStudentSummary,
} = require('../src/utils/advisingStudentSummary');

describe('advising student summary', () => {
  test.each([
    [3, 'Good Academic Standing', 34, 34],
    [4, 'Probation', 34, 26],
    [5, 'Probation', 30, 23],
    [7, 'Probation', 28, 21],
    [8, 'Probation', 24, 18],
    [2, 'Good Academic Standing', null, null],
  ])('calculates standard and probation allowances for semester %i and %s', (currentSemester, academicStanding, standard, adjusted) => {
    expect(calculateCreditHourAllowances({ currentSemester, academicStanding })).toEqual({
      standardAllowance: standard,
      allowance: adjusted,
    });
  });

  test('uses the recorded reason or derives probation when it is absent', () => {
    expect(deriveAdvisingReason({ advisingReason: 'Transfer from another major/university' }, []))
      .toBe('Transfer from another major/university');
    expect(deriveAdvisingReason({ major: 'CS', academicStanding: 'Probation' }, [])).toBe('Probation');
  });

  test('uses GPA rather than stale stored standing when determining probation', () => {
    expect(deriveAdvisingReason({ major: 'CS', gpa: 3.6, academicStanding: 'Probation' }, []))
      .toBeNull();
    expect(calculateCreditHourAllowances({
      currentSemester: 8,
      gpa: 3.6,
      academicStanding: 'Probation',
    })).toEqual({ standardAllowance: 24, allowance: 24 });
  });

  test('derives an undeclared-major reason and only returns recognized reasons', () => {
    expect(deriveAdvisingReason({ major: null }, [])).toBe('Undeclared CS or DMET major');
    expect(deriveAdvisingReason({ major: 'CS', advisingReason: 'Unrecognized reason' }, [])).toBeNull();
  });

  test('derives failed-course, unattended, and transfer reasons', () => {
    const failed = (code, term) => ({
      academicResult: 'failed',
      term: { _id: term },
      offering: { course: { code } },
    });
    expect(deriveAdvisingReason({ major: 'CS' }, [
      failed('CSEN 102', 'term-1'),
      failed('MATH 103', 'term-1'),
      failed('PHYS 101', 'term-1'),
    ])).toBe('More than two failed courses in a season');
    expect(deriveAdvisingReason({ major: 'CS' }, [{ academicResult: 'unattended' }])).toBe('Unattended courses');
    expect(deriveAdvisingReason({ major: 'CS', transferOrigin: 'Other university' }, []))
      .toBe('Transfer from another major/university');
  });

  test('does not use a stale manually stored workflow status when an advising draft is absent', () => {
    expect(buildAdvisingStudentSummary({
      role: 'Advising Student',
      major: 'CS',
      currentSemester: 5,
      workflowStatus: 'Pending Approval',
      blockingStep: 'Old blocking step',
    }, [], [])).toMatchObject({
      workflowStatus: 'Not Started',
      scheduleStatus: 'Not started',
      blockingStep: null,
    });
  });

  test('allows up to two failed courses from semesters 1-6 when all English courses are passed', () => {
    const courses = [
      { code: 'CSEN 102', name: 'Intro to CS', recommendedSemester: 1, type: 'core' },
      { code: 'AS 102', name: 'English for Academic Purposes', recommendedSemester: 1, type: 'huma' },
      { code: 'RPW 401', name: 'Research Paper Writing', recommendedSemester: 4, type: 'huma' },
      { code: 'MATH 501', name: 'Discrete Math', recommendedSemester: 5, type: 'core' },
      { code: 'CSEN 601', name: 'Computer Architecture', recommendedSemester: 6, type: 'core' },
    ];
    const registration = (code, academicResult) => ({
      offering: { course: { code } },
      academicResult,
    });
    const student = { currentSemester: 7, major: 'CS' };

    expect(isBachelorProjectEligible(student, courses, [
      registration('AS 102', 'passed'),
      registration('RPW 401', 'passed'),
      registration('MATH 501', 'passed'),
      registration('CSEN 102', 'failed'),
      registration('CSEN 601', 'failed'),
    ])).toBe(true);

    expect(isBachelorProjectEligible(student, courses, [
      registration('AS 102', 'passed'),
      registration('RPW 401', 'passed'),
      registration('MATH 501', 'failed'),
      registration('CSEN 102', 'failed'),
      registration('CSEN 601', 'failed'),
    ])).toBe(false);
  });
});
