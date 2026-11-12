const mongoose = require('mongoose');
const ExtraHoursRequest = require('../src/models/ExtraHoursRequest');
const FinancialRecord = require('../src/models/FinancialRecord');

const id = () => new mongoose.Types.ObjectId();
const validated = async (doc) => {
  try { await doc.validate(); return null; } catch (err) { return err.errors; }
};

describe('ExtraHoursRequest', () => {
  const request = (items) => new ExtraHoursRequest({ student: id(), advisor: id(), items });

  it('prices repeated hours at 1000 and new hours at 800 and totals them (req 83)', async () => {
    const r = request([
      { course: id(), code: 'MATH 103', name: 'Maths', creditHours: 4, repeated: true },
      { course: id(), code: 'CSEN 102', name: 'Intro CS', creditHours: 3 },
    ]);
    expect(await validated(r)).toBeNull();
    expect(r.items.map((i) => [i.pricePerHour, i.subtotal])).toEqual([[1000, 4000], [800, 2400]]);
    expect(r.requestedHours).toBe(7);
    expect(r.totalCost).toBe(6400);
    expect(r.code).toMatch(/^EHR-[A-Z0-9]+$/);
  });

  it('ignores prices sent by a client', async () => {
    const r = request([{ course: id(), code: 'X', name: 'X', creditHours: 2, pricePerHour: 1, subtotal: 2 }]);
    await r.validate();
    expect(r.totalCost).toBe(1600);
  });

  it('starts pending with no settlement and inactive hours', async () => {
    const r = request([{ course: id(), code: 'X', name: 'X', creditHours: 2 }]);
    await r.validate();
    expect(r.decision.status).toBe('Pending');
    expect(r.settlement.status).toBeNull();
    expect(r.hoursActive).toBe(false);
  });

  it('needs at least one course and only accepts the sheet statuses', async () => {
    expect(await validated(request([]))).toHaveProperty('items');
    const r = request([{ course: id(), code: 'X', name: 'X', creditHours: 2 }]);
    r.settlement.status = 'Half paid';
    expect(await validated(r)).toHaveProperty(['settlement.status']);
  });
});

describe('FinancialRecord', () => {
  const base = { request: id(), requestCode: 'EHR-ABC', student: id(), amount: 2400 };

  it('a payment needs a method, gets a TXN reference and starts Pending', async () => {
    const r = new FinancialRecord({ ...base, option: 'Pay now', method: 'Gateway' });
    expect(await validated(r)).toBeNull();
    expect(r.reference).toMatch(/^TXN-/);
    expect(r.status).toBe('Pending');
    expect(await validated(new FinancialRecord({ ...base, option: 'Pay now' }))).toHaveProperty('method');
  });

  it('a deferred charge has no method, names its installment, gets a DEF reference and starts Outstanding', async () => {
    const r = new FinancialRecord({ ...base, option: 'Next installment', installment: 'Spring 2026/2027 installment' });
    expect(await validated(r)).toBeNull();
    expect(r.reference).toMatch(/^DEF-/);
    expect(r.status).toBe('Outstanding');
    expect(await validated(new FinancialRecord({ ...base, option: 'Next installment' }))).toHaveProperty('installment');
    expect(await validated(new FinancialRecord({ ...base, option: 'Next installment', installment: 'X', method: 'Wallet' }))).toHaveProperty('method');
  });

  it('relevantDate follows the latest status change (reqs 98, 100)', () => {
    const r = new FinancialRecord({ ...base, option: 'Pay now', method: 'Wallet', paidAt: new Date('2026-10-01') });
    expect(r.relevantDate).toEqual(new Date('2026-10-01'));
    r.refundedAt = new Date('2026-10-05');
    expect(r.relevantDate).toEqual(new Date('2026-10-05'));
  });

  it('keeps a refund as a reversal record (req 102)', async () => {
    const r = new FinancialRecord({
      ...base, option: 'Pay now', method: 'Wallet', status: 'Refunded',
      reversal: { kind: 'Refund', reason: 'Course cancelled', by: id(), walletTransaction: id() },
    });
    expect(await validated(r)).toBeNull();
    expect(r.reversal.kind).toBe('Refund');
  });
});
