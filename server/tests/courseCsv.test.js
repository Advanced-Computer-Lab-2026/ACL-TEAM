const { COLUMNS, validateCourseCsv } = require('../src/utils/courseCsv');

const csvWithSemester = (semester) => [
  COLUMNS.map((column) => column.header).join(','),
  `CSEN 704,Advanced Computer Lab,4,core,CS,${semester},Winter,,0,0,4`,
].join('\n');

describe('course CSV semester validation', () => {
  it('accepts the highest supported semester', () => {
    const result = validateCourseCsv(csvWithSemester(10));

    expect(result.rowErrors).toEqual([]);
    expect(result.courses[0].recommendedSemester).toBe(10);
  });

  it('rejects semesters outside the supported 1-10 range', () => {
    const result = validateCourseCsv(csvWithSemester(11));

    expect(result.courses).toEqual([]);
    expect(result.rowErrors).toContainEqual({
      line: 2,
      field: 'recommended_semester',
      message: 'Semester must be a whole number from 1 to 10, or blank.',
    });
  });
});
