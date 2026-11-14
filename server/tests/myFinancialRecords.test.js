const request = require('supertest');
const jwt = require('jsonwebtoken');
const User = require('../src/models/User');
const FinancialRecord = require('../src/models/FinancialRecord');
const app = require('../src/app');

// Req 97 - an Advising Student views their extra-hours payment and deferred-charge history.

jest.mock('../src/models/User', () => ({ findById: jest.fn(), find: jest.fn() }));

const loginAs = (role, id = 'stu1') => {
  const user = { _id: id, role, isActive: true };
  const q = Promise.resolve(user);
  q.select = () => Promise.resolve(user);
  User.findById.mockReturnValue(q);
  return `Bearer ${jwt.sign({ id }, process.env.JWT_SECRET)}`;
};

const record = (over = {}) => ({
  _id: 'r1', request: 'q1', requestCode: 'EHR-ABC', student: 'stu1',
  amount: 2400, option: 'Pay now', method: 'Wallet', reference: 'TXN-1', status: 'Paid', relevantDate: new Date('2026-10-01'), ...over,
});

let lastFilter;
let query;
beforeEach(() => {
  process.env.JWT_SECRET = 'test-secret';
  jest.restoreAllMocks();
  jest.spyOn(FinancialRecord, 'find').mockImplementation((filter) => {
    lastFilter = filter;
    query = {
      sort: jest.fn(() => query),
      limit: jest.fn(() => Promise.resolve([
        record(),
        record({ _id: 'r2', option: 'Next installment', method: null, reference: 'DEF-1', installment: 'Spring 2026/2027 installment', status: 'Outstanding', relevantDate: new Date('2026-11-02') }),
        record({ _id: 'r3', method: 'Gateway', reference: 'TXN-2', status: 'Failed', relevantDate: new Date('2026-09-15') }),
      ])),
    };
    return query;
  });
});

const mine = (role = 'Advising Student') => request(app).get('/api/financial-records/mine').set('Authorization', loginAs(role));

describe('GET /api/financial-records/mine (req 97)', () => {
  it('lists only my records with their request, amount, settlement option, method, reference and status, newest first', async () => {
    const res = await mine();
    expect(res.statusCode).toBe(200);
    expect(lastFilter).toEqual({ student: 'stu1' });
    expect(res.body.total).toBe(3);
    expect(res.body.records.map((r) => r.reference)).toEqual(['DEF-1', 'TXN-1', 'TXN-2']);
    expect(res.body.records[0]).toEqual({
      _id: 'r2', request: 'q1', requestCode: 'EHR-ABC', amount: 2400, option: 'Next installment', method: null,
      reference: 'DEF-1', installment: 'Spring 2026/2027 installment', status: 'Outstanding', relevantDate: '2026-11-02T00:00:00.000Z',
    });
    // The student's own details are not repeated on every record
    expect(res.body.records[0]).not.toHaveProperty('student');
  });

  it('is only for Advising Students', async () => {
    expect((await mine('Coordinator')).statusCode).toBe(403);
    expect((await mine('Normal Student')).statusCode).toBe(403);
  });

  it('answers 500 with a message when the records cannot be loaded', async () => {
    FinancialRecord.find.mockImplementation(() => { throw new Error('db down'); });
    const res = await mine();
    expect(res.statusCode).toBe(500);
    expect(res.body.message).toBe('Could not load your extra-hours payments');
  });
});
