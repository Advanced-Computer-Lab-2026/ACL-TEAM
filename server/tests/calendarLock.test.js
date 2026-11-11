const CalendarOperationLock = require('../src/models/CalendarOperationLock');
const { withCalendarLock } = require('../src/services/calendarLockService');
jest.mock('../src/models/CalendarOperationLock', () => ({
  init: jest.fn(), findOneAndUpdate: jest.fn(), updateOne: jest.fn(), deleteOne: jest.fn(),
}));
beforeEach(() => {
  jest.clearAllMocks();
  CalendarOperationLock.init.mockResolvedValue();
  CalendarOperationLock.findOneAndUpdate.mockResolvedValue({});
  CalendarOperationLock.updateOne.mockResolvedValue({ matchedCount: 1 });
  CalendarOperationLock.deleteOne.mockResolvedValue({});
});

test('runs and renews a leased operation, then releases its own lock', async () => {
  expect(await withCalendarLock('student1', async (operation) => { await operation.renew(); return 'done'; })).toBe('done');
  const owner = CalendarOperationLock.findOneAndUpdate.mock.calls[0][1].$set.owner;
  expect(CalendarOperationLock.deleteOne).toHaveBeenCalledWith({ student: 'student1', owner });
  expect(CalendarOperationLock.updateOne.mock.calls[0][0]).toMatchObject({ student: 'student1', owner });
});

test('a unique-index conflict rejects concurrent work without running it', async () => {
  CalendarOperationLock.findOneAndUpdate.mockRejectedValue({ code: 11000 });
  const work = jest.fn();
  await expect(withCalendarLock('student1', work)).rejects.toMatchObject({ status: 409 });
  expect(work).not.toHaveBeenCalled();
  expect(CalendarOperationLock.deleteOne).not.toHaveBeenCalled();
});

test('expired or stolen leases abort work and release only the old owner', async () => {
  CalendarOperationLock.updateOne.mockResolvedValue({ matchedCount: 0 });
  await expect(withCalendarLock('student1', (operation) => operation.renew())).rejects.toMatchObject({ status: 409 });
  expect(CalendarOperationLock.deleteOne).toHaveBeenCalledTimes(1);
});

test('work failures release the lock', async () => {
  await expect(withCalendarLock('student1', async () => { throw new Error('operation failed'); })).rejects.toThrow('operation failed');
  expect(CalendarOperationLock.deleteOne).toHaveBeenCalledTimes(1);
});

test('release failures do not conceal a successful operation', async () => {
  CalendarOperationLock.deleteOne.mockRejectedValue(new Error('database failed'));
  expect(await withCalendarLock('student1', async () => 'done')).toBe('done');
});
