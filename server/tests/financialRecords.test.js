const request = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const FinancialRecord = require('../src/models/FinancialRecord');
const FinancialReversalRequest = require('../src/models/FinancialReversalRequest');
const app = require('../src/app');

jest.mock('../src/models/User', () => ({ findById: jest.fn(), find: jest.fn() }));

const loginAs = (role) => {
  const user = { _id: 'u1', role, isActive: true };
  const q = Promise.resolve(user);
  q.select = () => Promise.resolve(user);
  User.findById.mockReturnValue(q);
  return `Bearer ${jwt.sign({ id: 'u1' }, process.env.JWT_SECRET)}`;
};

const record = (over = {}) => ({
  _id: 'r1', request: 'q1', requestCode: 'EHR-ABC', student: { _id: 's1', fullName: 'Omar Hassan', studentId: '64-20001', email: 'o@student.guc.edu.eg' },
  amount: 2400, option: 'Pay now', method: 'Wallet', reference: 'TXN-123', status: 'Paid', relevantDate: new Date('2026-10-01'), ...over,
});

let lastFilter;
beforeEach(() => {
  process.env.JWT_SECRET = 'test-secret';
  jest.restoreAllMocks();
  User.find.mockReset();
  User.find.mockReturnValue({ select: jest.fn().mockResolvedValue([{ _id: 's1' }]) });
  jest.spyOn(FinancialRecord, 'find').mockImplementation((filter) => {
    lastFilter = filter;
    const q = { populate: () => q, sort: () => q, limit: () => Promise.resolve([record(), record({ _id: 'r2', option: 'Next installment', method: null, reference: 'DEF-9', status: 'Outstanding' })]) };
    return q;
  });
  // A student has asked to refund r1 (req 102)
  jest.spyOn(FinancialReversalRequest, 'find').mockReturnValue({ select: jest.fn().mockResolvedValue([{ record: 'r1', kind: 'Refund' }]) });
});

const get = (query = '', role = 'Coordinator') =>
  request(app).get(`/api/financial-records${query}`).set('Authorization', loginAs(role));

describe('GET /api/financial-records (req 98)', () => {
  it('lists records with student, request, amount, option, reference, date and status', async () => {
    const res = await get();
    expect(res.statusCode).toBe(200);
    expect(res.body.total).toBe(2);
    expect(res.body.records[0]).toMatchObject({
      student: { fullName: 'Omar Hassan', studentId: '64-20001' }, requestCode: 'EHR-ABC',
      amount: 2400, option: 'Pay now', reference: 'TXN-123', status: 'Paid',
    });
    expect(res.body.filterOptions.statuses).toContain('Refunded');
    expect(lastFilter).toEqual({});
    expect(res.body.records.map((r) => r.reversalRequested)).toEqual(['Refund', null]);
  });

  it('is open to Administrators too, but not to Advisors or students', async () => {
    expect((await get('', 'Administrator')).statusCode).toBe(200);
    expect((await get('', 'Advisor')).statusCode).toBe(403);
    expect((await get('', 'Advising Student')).statusCode).toBe(403);
  });
});

describe('search (req 99)', () => {
  it('matches student ID, request ID, transaction or deferred-charge reference', async () => {
    await get('?search=64-20001');
    expect(User.find).toHaveBeenCalledWith({ studentId: { $in: [/64-20001/i] } });
    expect(lastFilter.$or).toEqual([
      { reference: { $in: [/64-20001/i] } },
      { requestCode: { $in: [/64-20001/i] } },
      { student: { $in: ['s1'] } },
    ]);
  });

  it('accepts several comma-separated terms and treats them as plain text', async () => {
    await get(`?search=${encodeURIComponent('TXN-1, DEF-(2')}`);
    expect(lastFilter.$or[0].reference.$in.map(String)).toEqual(['/TXN-1/i', '/DEF-\\(2/i']);
  });
});

describe('filters (req 100)', () => {
  it('filters by settlement option, status and date range together with the search', async () => {
    const res = await get('?search=EHR&option=Next%20installment&status=Outstanding&dateFrom=2026-10-01&dateTo=2026-10-31');
    expect(res.statusCode).toBe(200);
    expect(lastFilter).toMatchObject({ option: 'Next installment', status: 'Outstanding' });
    expect(lastFilter.$or).toHaveLength(3);
    const [gte, lte] = lastFilter.$expr.$and;
    expect(gte.$gte[1]).toEqual(new Date('2026-10-01T00:00:00.000Z'));
    expect(lte.$lte[1]).toEqual(new Date('2026-10-31T23:59:59.999Z'));
  });

  it('rejects unknown options, statuses and bad dates', async () => {
    const res = await get('?option=Cash&status=Lost&dateFrom=2026-13-40&dateTo=x');
    expect(res.statusCode).toBe(400);
    expect(Object.keys(res.body.errors).sort()).toEqual(['dateFrom', 'dateTo', 'option', 'status']);
  });

  it('rejects an end date before the start date', async () => {
    const res = await get('?dateFrom=2026-10-31&dateTo=2026-10-01');
    expect(res.body.errors.dateTo).toMatch(/on or after/);
  });
});
