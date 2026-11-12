const { beforeDeadline, sameCodes, overlaps } = require('../src/utils/requestScheduleRules');
// End-to-end request, occupancy and concurrency coverage is in scheduleRequests.integration.test.js.
test('date-only deadlines include the final day and reject the following day', () => {
  expect(beforeDeadline('2026-11-12', new Date('2026-11-12T23:59:59Z'))).toBe(true);
  expect(beforeDeadline('2026-11-12', new Date('2026-11-13T00:00:00Z'))).toBe(false);
});
test('precise deadlines keep their exact cutoff', () => {
  expect(beforeDeadline('2026-11-12T12:00:00Z', new Date('2026-11-12T12:00:01Z'))).toBe(false);
});
test('subject matching compares complete unordered code sets', () => {
  expect(sameCodes(['A', 'B'], ['B', 'A'])).toBe(true);
  expect(sameCodes(['A', 'B'], ['A', 'C'])).toBe(false);
});
test('adjacent sessions are allowed, overlapping sessions are blocked only on the same day', () => {
  const a = { day: 'Sunday', startTime: '08:15', endTime: '09:45' };
  expect(overlaps(a, { ...a, startTime: '09:45', endTime: '11:15' })).toBe(false);
  expect(overlaps(a, { ...a, startTime: '09:00' })).toBe(true);
  expect(overlaps(a, { ...a, day: 'Monday' })).toBe(false);
});
