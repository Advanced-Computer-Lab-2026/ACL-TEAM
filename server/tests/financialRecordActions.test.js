const request = require('supertest');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../src/models/User');
const FinancialRecord = require('../src/models/FinancialRecord');
const ExtraHoursRequest = require('../src/models/ExtraHoursRequest');
const FinancialReversalRequest = require('../src/models/FinancialReversalRequest');
const WalletTransaction = require('../src/models/WalletTransaction');
const AdvisingScheduleDraft = require('../src/models/AdvisingScheduleDraft');
const app = require('../src/app');

jest.mock('../src/models/User', () => ({ findById: jest.fn(), find: jest.fn(), findOneAndUpdate: jest.fn(), updateOne: jest.fn() }));

const id = () => new mongoose.Types.ObjectId();
const STAFF = id();
const STUDENT = id();
const REQUEST = id();
const RECORD = id();

// A query that can be awaited directly or after .select / .populate / .sort / .lean
const q = (value) => {
  const chain = { select: () => chain, populate: () => chain, sort: () => chain, lean: () => chain, limit: () => chain };
  chain.then = (resolve, reject) => Promise.resolve(value).then(resolve, reject);
  return chain;
};

let role;
const auth = (r = 'Coordinator') => {
  role = r;
  return `Bearer ${jwt.sign({ id: String(STAFF) }, process.env.JWT_SECRET)}`;
};

let record;
let extraRequest;
let draft;
beforeEach(() => {
  process.env.JWT_SECRET = 'test-secret';
  jest.restoreAllMocks();
  Object.values(User).forEach((fn) => fn.mockReset && fn.mockReset());
  User.findById.mockImplementation((uid) => q(String(uid) === String(STAFF)
    ? { _id: STAFF, role, isActive: true, fullName: 'Coordinator User' }
    : { _id: STUDENT, fullName: 'Omar Hassan', role: 'Advising Student', toObject() { return { fullName: 'Omar Hassan' }; } }));
  User.findOneAndUpdate.mockReturnValue(q({ _id: STUDENT, walletBalance: 5000 }));
  User.updateOne.mockResolvedValue({});

  record = {
    _id: RECORD, request: REQUEST, requestCode: 'EHR-1', student: STUDENT, amount: 3200, option: 'Pay now',
    method: 'Wallet', reference: 'TXN-1', status: 'Paid', paidAt: new Date('2026-10-01'),
  };
  extraRequest = {
    _id: REQUEST, student: STUDENT, requestedHours: 4, hoursActive: true, history: [{ action: 'Paid' }],
    items: [
      { code: 'CSEN 102', creditHours: 2, repeated: false },
      { code: 'MATH 103', creditHours: 2, repeated: true },
    ],
  };
  draft = {
    _id: id(), status: 'Draft', courses: [
      { courseCode: 'CSEN 102', mandatory: false, assignedSlots: [] },
      { courseCode: 'MATH 103', mandatory: true, assignedSlots: [] },
    ],
  };

  jest.spyOn(FinancialRecord, 'findById').mockImplementation(() => q(record));
  jest.spyOn(FinancialRecord, 'findOneAndUpdate').mockImplementation((filter, update) => q(
    filter.status === record.status ? { ...record, status: update.$set.status } : null
  ));
  jest.spyOn(FinancialRecord, 'updateOne').mockResolvedValue({});
  jest.spyOn(FinancialRecord, 'find').mockImplementation(() => q([]));
  jest.spyOn(WalletTransaction, 'create').mockResolvedValue({ _id: id() });
  jest.spyOn(ExtraHoursRequest, 'findById').mockImplementation(() => q(extraRequest));
  jest.spyOn(ExtraHoursRequest, 'updateOne').mockResolvedValue({});
  jest.spyOn(AdvisingScheduleDraft, 'findOne').mockImplementation(() => q(draft));
  jest.spyOn(AdvisingScheduleDraft, 'updateOne').mockResolvedValue({});
  jest.spyOn(FinancialReversalRequest, 'updateMany').mockResolvedValue({});
  jest.spyOn(FinancialReversalRequest, 'find').mockImplementation(() => q([]));
});

const reverse = (body = { reason: 'Course was cancelled' }, r) =>
  request(app).post(`/api/financial-records/${RECORD}/reverse`).set('Authorization', auth(r)).send(body);

describe('POST /api/financial-records/:id/reverse (req 102)', () => {
  it('refunds a paid record to the wallet exactly once', async () => {
    const res = await reverse();
    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('Refunded');
    expect(res.body.balanceAfter).toBe(5000);

    const [claimFilter, claimUpdate] = FinancialRecord.findOneAndUpdate.mock.calls[0];
    expect(claimFilter).toEqual({ _id: RECORD, status: 'Paid' }); // only a still-paid record can be claimed
    expect(claimUpdate.$set).toMatchObject({ status: 'Refunded', reversal: expect.objectContaining({ kind: 'Refund', by: STAFF }) });
    expect(User.findOneAndUpdate).toHaveBeenCalledWith({ _id: STUDENT }, { $inc: { walletBalance: 3200 } }, { new: true });
    expect(WalletTransaction.create).toHaveBeenCalledWith(expect.objectContaining({ type: 'refund', amount: 3200, balanceAfter: 5000, reference: 'TXN-1' }));
    expect(ExtraHoursRequest.updateOne.mock.calls[0][1].$set).toEqual({ hoursActive: false, 'settlement.status': 'Refunded' });
    expect(FinancialReversalRequest.updateMany).toHaveBeenCalledWith({ record: RECORD, status: 'Pending' }, { $set: { status: 'Approved' } });
  });

  it('revokes the extra hours and removes only the extra courses without slots', async () => {
    draft.courses.push({ courseCode: 'CSEN 102', mandatory: false, assignedSlots: [] });
    const res = await reverse();
    expect(res.body.revoked).toMatchObject({ hoursRevoked: 4, kept: [] });
    expect(res.body.revoked.removed).toContain('CSEN 102');
    expect(res.body.revoked.removed).not.toContain('MATH 103'); // repeated course stays mandatory
    const [, decrement] = AdvisingScheduleDraft.updateOne.mock.calls[0];
    expect(JSON.stringify(decrement)).toContain('$subtract');
    expect(AdvisingScheduleDraft.updateOne.mock.calls[1][1].$pull.courses.courseCode.$in).toEqual(['CSEN 102', 'CSEN 102']);
  });

  it('keeps an extra course that already has slots and tells the Coordinator', async () => {
    draft.courses[0].assignedSlots = [id()];
    const res = await reverse();
    expect(res.body.revoked.kept).toEqual(['CSEN 102']);
    expect(res.body.message).toMatch(/CSEN 102 already has slots/);
  });

  it('does not take back hours that were never added, or touch a processed schedule', async () => {
    extraRequest.history.push({ action: 'Hours active', note: 'The schedule is already processed' });
    await reverse();
    expect(JSON.stringify(AdvisingScheduleDraft.updateOne.mock.calls)).not.toContain('$subtract');

    AdvisingScheduleDraft.updateOne.mockClear();
    record.status = 'Paid';
    extraRequest.history = [];
    draft.status = 'Processed';
    const res = await reverse();
    expect(AdvisingScheduleDraft.updateOne).not.toHaveBeenCalled();
    expect(res.body.message).toMatch(/already processed/);
  });

  it('cancels an outstanding deferred charge without touching the wallet', async () => {
    Object.assign(record, { option: 'Next installment', method: null, reference: 'DEF-1', status: 'Outstanding', installment: 'Spring 2026/2027 installment' });
    const res = await reverse();
    expect(res.statusCode).toBe(200);
    expect(res.body.status).toBe('Cancelled');
    expect(User.findOneAndUpdate).not.toHaveBeenCalled();
    expect(WalletTransaction.create).not.toHaveBeenCalled();
    expect(ExtraHoursRequest.updateOne.mock.calls[0][1].$set['settlement.status']).toBe('Cancelled');
  });

  it('never refunds twice', async () => {
    record.status = 'Refunded';
    const res = await reverse();
    expect(res.statusCode).toBe(409);
    expect(res.body.message).toMatch(/already refunded/);
    expect(User.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('refuses when another staff member reversed it first', async () => {
    FinancialRecord.findOneAndUpdate.mockImplementation(() => q(null));
    const res = await reverse();
    expect(res.statusCode).toBe(409);
    expect(User.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('puts everything back when the wallet cannot be credited', async () => {
    WalletTransaction.create.mockRejectedValue(new Error('db down'));
    const res = await reverse();
    expect(res.statusCode).toBe(500);
    expect(User.updateOne).toHaveBeenCalledWith({ _id: STUDENT }, { $inc: { walletBalance: -3200 } });
    const restore = FinancialRecord.updateOne.mock.calls.find(([, u]) => u.$set?.status === 'Paid');
    expect(restore[1].$unset).toEqual({ refundedAt: 1, reversal: 1 });
    expect(ExtraHoursRequest.updateOne).not.toHaveBeenCalled();
  });

  it('refuses failed or pending records and asks for a reason', async () => {
    record.status = 'Failed';
    expect((await reverse()).statusCode).toBe(409);
    record.status = 'Paid';
    const res = await reverse({ reason: 'no' });
    expect(res.statusCode).toBe(400);
    expect(res.body.errors.reason).toBeDefined();
  });

  it('is for Coordinators and Administrators only', async () => {
    expect((await reverse(undefined, 'Administrator')).statusCode).toBe(200);
    record.status = 'Paid';
    expect((await reverse(undefined, 'Advisor')).statusCode).toBe(403);
    expect((await reverse(undefined, 'Advising Student')).statusCode).toBe(403);
  });
});

describe('POST /api/financial-records/reversal-requests/:id/reject (req 102)', () => {
  const reject = (rid, body = { reason: 'Hours were already used' }) =>
    request(app).post(`/api/financial-records/reversal-requests/${rid}/reject`).set('Authorization', auth()).send(body);

  it('rejects a pending student request and records it in the request history', async () => {
    const rid = id();
    jest.spyOn(FinancialReversalRequest, 'findOneAndUpdate').mockResolvedValue({
      _id: rid, request: REQUEST, student: STUDENT, kind: 'Refund', requestCode: 'EHR-1', recordReference: 'TXN-1', status: 'Rejected',
    });
    const res = await reject(rid);
    expect(res.statusCode).toBe(200);
    expect(FinancialReversalRequest.findOneAndUpdate.mock.calls[0][0]).toEqual({ _id: String(rid), status: 'Pending' });
    expect(ExtraHoursRequest.updateOne.mock.calls[0][1].$push.history).toMatchObject({ action: 'Refund request rejected', note: 'Hours were already used' });
    expect(FinancialRecord.findOneAndUpdate).not.toHaveBeenCalled();
  });

  it('refuses a request that was already answered', async () => {
    jest.spyOn(FinancialReversalRequest, 'findOneAndUpdate').mockResolvedValue(null);
    jest.spyOn(FinancialReversalRequest, 'exists').mockResolvedValue({ _id: 'x' });
    expect((await reject(id())).statusCode).toBe(409);
  });
});

describe('GET /api/financial-records/:id (req 101)', () => {
  it('returns the record, its request, other attempts, reversal requests and what can be done', async () => {
    record.student = { _id: STUDENT, fullName: 'Omar Hassan', studentId: '64-20001', email: 'o@x', walletBalance: 100 };
    FinancialRecord.find.mockImplementation(() => q([{ ...record, _id: id(), reference: 'TXN-0', status: 'Failed' }]));
    FinancialReversalRequest.find.mockImplementation(() => q([{ _id: id(), kind: 'Refund', reason: 'Dropped', status: 'Pending' }]));
    extraRequest.code = 'EHR-1';
    const res = await request(app).get(`/api/financial-records/${RECORD}`).set('Authorization', auth('Administrator'));
    expect(res.statusCode).toBe(200);
    expect(res.body.record).toMatchObject({ reference: 'TXN-1', status: 'Paid', student: { studentId: '64-20001', walletBalance: 100 } });
    expect(res.body.request).toMatchObject({ code: 'EHR-1', requestedHours: 4 });
    expect(res.body.related[0]).toMatchObject({ reference: 'TXN-0', status: 'Failed' });
    expect(res.body.reversalRequests[0]).toMatchObject({ kind: 'Refund', status: 'Pending' });
    expect(res.body.reversible).toBe('Refund');
  });

  it('returns 404 for an unknown or invalid id', async () => {
    expect((await request(app).get('/api/financial-records/nope').set('Authorization', auth())).statusCode).toBe(404);
  });
});

describe('GET /api/financial-records/export (req 127)', () => {
  const rows = () => [{
    ...record, student: { _id: STUDENT, fullName: '=HYPERLINK("x")', studentId: '64-20001' }, relevantDate: new Date('2026-10-01'),
  }];

  it('downloads the filtered records as CSV, safe to open in Excel', async () => {
    FinancialRecord.find.mockImplementation((filter) => { lastFilter = filter; return q(rows()); });
    let lastFilter;
    const res = await request(app).get('/api/financial-records/export?status=Paid&option=Pay%20now')
      .set('Authorization', auth());
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="financial-records-\d{4}-\d{2}-\d{2}\.csv"/);
    const lines = res.text.replace(/^﻿/, '').trim().split('\r\n');
    expect(lines[0]).toBe('Reference,Request ID,Student ID,Student name,Amount (EGP),Settlement option,Payment method,Installment,Status,Date');
    expect(lines[1]).toBe('TXN-1,EHR-1,64-20001,"\'=HYPERLINK(""x"")",3200,Pay now,Wallet,,Paid,2026-10-01');
    expect(lastFilter).toMatchObject({ status: 'Paid', option: 'Pay now' });
  });

  it('uses the same filter checks as the list', async () => {
    const res = await request(app).get('/api/financial-records/export?dateFrom=2026-12-01&dateTo=2026-01-01').set('Authorization', auth());
    expect(res.statusCode).toBe(400);
  });

  it('is for Coordinators and Administrators only', async () => {
    expect((await request(app).get('/api/financial-records/export').set('Authorization', auth('Advisor'))).statusCode).toBe(403);
  });
});
