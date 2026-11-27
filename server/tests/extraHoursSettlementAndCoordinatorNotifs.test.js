const request = require('supertest');
const jwt = require('jsonwebtoken');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-extra-hours';

// Stripe is never called in tests: checkouts get a fake session, and each test says how Stripe reports it.
const mockStripeOutcome = { value: 'success' };
jest.mock('../src/services/stripeCheckout', () => ({
  ...jest.requireActual('../src/services/stripeCheckout'),
  isConfigured: () => true,
  createCheckout: jest.fn(async ({ reference }) => ({ id: `cs_test_${reference}`, url: `https://checkout.stripe.com/c/pay/cs_test_${reference}` })),
  resolveCheckout: jest.fn(async () => mockStripeOutcome.value),
}));

const app = require('../src/app');
const User = require('../src/models/User');
const Course = require('../src/models/Course');
const AdvisingScheduleDraft = require('../src/models/AdvisingScheduleDraft');
const ExtraHoursRequest = require('../src/models/ExtraHoursRequest');
const FinancialRecord = require('../src/models/FinancialRecord');
const FinancialReversalRequest = require('../src/models/FinancialReversalRequest');
const WalletTransaction = require('../src/models/WalletTransaction');
const Notification = require('../src/models/Notification');
const ROLES = require('../src/constants/roles');
const { NOTIFICATION_CATEGORIES } = require('../src/constants/notifications');
const { notifyCoordinators } = require('../src/services/notificationService');

const STUDENT_ID = '507f191e810c19729de86101';
const ADVISOR_ID = '507f191e810c19729de86102';
const COORD_ID = '507f191e810c19729de86103';
const TERM_ID = '507f191e810c19729de86104';
const COURSE_ID = '507f191e810c19729de86105';
const REQUEST_ID = '507f191e810c19729de86106';
const RECORD_ID = '507f191e810c19729de86107';
const DRAFT_ID = '507f191e810c19729de86108';

const query = (result) => {
  const q = {
    select: jest.fn().mockReturnThis(),
    populate: jest.fn().mockReturnThis(),
    sort: jest.fn().mockReturnThis(),
    limit: jest.fn().mockReturnThis(),
    lean: jest.fn().mockResolvedValue(result),
    then: (resolve, reject) => Promise.resolve(result).then(resolve, reject),
  };
  return q;
};

const studentUser = {
  _id: STUDENT_ID,
  fullName: 'Karim Mostafa',
  studentId: '64-20007',
  email: 'karim.mostafa@student.guc.edu.eg',
  role: ROLES.ADVISING_STUDENT,
  major: 'CS',
  currentSemester: 10,
  walletBalance: 2200,
  isActive: true,
  tokenVersion: 0,
};

const baseApprovedRequest = () => ({
  _id: REQUEST_ID,
  code: 'EHR-TEST001',
  student: { _id: STUDENT_ID, fullName: 'Karim Mostafa', studentId: '64-20007', email: 'karim.mostafa@student.guc.edu.eg', major: 'CS', currentSemester: 10 },
  advisor: { _id: ADVISOR_ID, fullName: 'Dr. Laila Mansour', email: 'laila.mansour@guc.edu.eg' },
  term: { _id: TERM_ID, name: 'Winter', academicYear: '2026/2027' },
  items: [
    { course: COURSE_ID, code: 'CSEN 901', name: 'Advanced AI', creditHours: 2, repeated: false, pricePerHour: 800, subtotal: 1600 },
  ],
  requestedHours: 2,
  totalCost: 1600,
  decision: { status: 'Approved', note: 'Eligible.', by: { _id: COORD_ID, fullName: 'Coordinator User' }, at: new Date() },
  settlement: { option: null, status: 'Awaiting Payment Choice' },
  hoursActive: false,
  history: [{ action: 'Submitted', at: new Date() }, { action: 'Approved', at: new Date() }],
  createdAt: new Date(),
});

const studentToken = () => `Bearer ${jwt.sign({ id: STUDENT_ID }, process.env.JWT_SECRET)}`;

beforeEach(() => {
  jest.restoreAllMocks();
  jest.spyOn(FinancialReversalRequest, 'find').mockImplementation(() => query([]));
  jest.spyOn(Notification, 'insertMany').mockResolvedValue([]);
});

describe('Extra-hours settlement, receipts, history & Coordinator notifications', () => {
  it('1. Advising Student views approved extra-hours request breakdown in Awaiting Payment Choice status', async () => {
    jest.spyOn(User, 'findById').mockImplementation(() => query(studentUser));
    jest.spyOn(ExtraHoursRequest, 'findOne').mockImplementation(() => query(baseApprovedRequest()));
    jest.spyOn(ExtraHoursRequest, 'findById').mockImplementation(() => query(baseApprovedRequest()));
    jest.spyOn(FinancialRecord, 'find').mockImplementation(() => query([]));

    const res = await request(app)
      .get(`/api/extra-hours-requests/${REQUEST_ID}`)
      .set('Authorization', studentToken());

    expect(res.statusCode).toBe(200);
    expect(res.body.request.settlement.status).toBe('Awaiting Payment Choice');
    expect(res.body.request.hoursActive).toBe(false);
    expect(res.body.request.totalCost).toBe(1600);
    expect(res.body.request.items[0]).toMatchObject({
      code: 'CSEN 901',
      creditHours: 2,
      pricePerHour: 800,
      subtotal: 1600,
    });
    expect(res.body.settlement).toMatchObject({
      canSettle: true,
      walletBalance: 2200,
      walletSufficient: true,
      nextInstallment: 'Spring 2026/2027 installment',
    });
  });

  it('2 & 3. Wallet payment requires confirmation, checks balance, deducts atomically, activates hours, and prevents double payment', async () => {
    const reqDoc = baseApprovedRequest();
    let balance = 2200;
    let claimed = false;

    jest.spyOn(User, 'findById').mockImplementation(() => query({ ...studentUser, walletBalance: balance }));
    jest.spyOn(ExtraHoursRequest, 'findOne').mockImplementation(() => query(reqDoc));
    jest.spyOn(FinancialRecord, 'find').mockImplementation(() => query([]));
    jest.spyOn(FinancialRecord, 'updateMany').mockResolvedValue({ modifiedCount: 0 });
    jest.spyOn(ExtraHoursRequest, 'findOneAndUpdate').mockImplementation(() => {
      if (claimed) return query(null);
      claimed = true;
      reqDoc.hoursActive = true;
      reqDoc.settlement = { option: 'Pay now', status: 'Paid' };
      return query(reqDoc);
    });
    jest.spyOn(User, 'findOneAndUpdate').mockImplementation((filter) => {
      const min = filter?.walletBalance?.$gte ?? 0;
      if (balance < min) return query(null);
      balance -= 1600;
      return query({ _id: STUDENT_ID, walletBalance: balance });
    });
    jest.spyOn(FinancialRecord, 'create').mockImplementation(async (doc) => ({ _id: RECORD_ID, reference: 'TXN-WALLET1', ...doc }));
    jest.spyOn(WalletTransaction, 'create').mockImplementation(async (doc) => doc);
    jest.spyOn(AdvisingScheduleDraft, 'findOne').mockImplementation(() => query({ _id: DRAFT_ID, status: 'Draft', processedAt: null }));
    const draftUpdateSpy = jest.spyOn(AdvisingScheduleDraft, 'updateOne').mockResolvedValue({ modifiedCount: 1 });
    jest.spyOn(Course, 'find').mockImplementation(() => query([{ _id: COURSE_ID, code: 'CSEN 901', name: 'Advanced AI', type: 'core', creditHours: 2 }]));

    // Unconfirmed attempt is rejected without activating or charging
    const unconfirmed = await request(app)
      .post(`/api/extra-hours-requests/${REQUEST_ID}/settle/wallet`)
      .set('Authorization', studentToken())
      .send({});
    expect(unconfirmed.statusCode).toBe(400);
    expect(balance).toBe(2200);
    expect(claimed).toBe(false);

    // Insufficient balance check
    balance = 500;
    const insufficient = await request(app)
      .post(`/api/extra-hours-requests/${REQUEST_ID}/settle/wallet`)
      .set('Authorization', studentToken())
      .send({ confirm: true });
    expect(insufficient.statusCode).toBe(400);
    expect(insufficient.body.message).toMatch(/not enough/i);
    expect(claimed).toBe(false);

    // Valid wallet payment
    balance = 2200;
    const paid = await request(app)
      .post(`/api/extra-hours-requests/${REQUEST_ID}/settle/wallet`)
      .set('Authorization', studentToken())
      .send({ confirm: true });
    expect(paid.statusCode).toBe(201);
    expect(paid.body.balance).toBe(600);
    expect(paid.body.activation.applied).toBe(true);
    expect(draftUpdateSpy).toHaveBeenCalledWith({ _id: DRAFT_ID }, { $inc: { approvedExtraHours: 2 } });

    // Second payment attempt is blocked
    const doublePay = await request(app)
      .post(`/api/extra-hours-requests/${REQUEST_ID}/settle/wallet`)
      .set('Authorization', studentToken())
      .send({ confirm: true });
    expect(doublePay.statusCode).toBe(409);
  });

  it('3 & 5. Stripe gateway rejects card data, keeps unpaid on failure/cancel, and allows retry to succeed', async () => {
    const reqDoc = baseApprovedRequest();
    jest.spyOn(User, 'findById').mockImplementation(() => query(studentUser));
    jest.spyOn(ExtraHoursRequest, 'findOne').mockImplementation(() => query(reqDoc));
    jest.spyOn(FinancialRecord, 'find').mockImplementation(() => query([]));
    jest.spyOn(FinancialRecord, 'findOne').mockResolvedValue(null);
    jest.spyOn(FinancialRecord, 'create').mockImplementation(async (doc) => ({
      _id: RECORD_ID,
      reference: 'TXN-SBX1',
      ...doc,
      save: jest.fn().mockResolvedValue(undefined),
    }));
    jest.spyOn(ExtraHoursRequest, 'updateOne').mockImplementation(async (_filter, update) => {
      if (update?.$set?.['settlement.status']) {
        reqDoc.settlement.status = update.$set['settlement.status'];
        reqDoc.settlement.option = update.$set['settlement.option'];
      }
      return { modifiedCount: 1 };
    });

    // Security rule: never accept card/CVV/password fields
    const cardRejected = await request(app)
      .post(`/api/extra-hours-requests/${REQUEST_ID}/settle/gateway`)
      .set('Authorization', studentToken())
      .send({ cardNumber: '4111111111111111', cvv: '123' });
    expect(cardRejected.statusCode).toBe(400);

    // Start checkout -> stays unpaid
    const startRes = await request(app)
      .post(`/api/extra-hours-requests/${REQUEST_ID}/settle/gateway`)
      .set('Authorization', studentToken())
      .send({});
    expect(startRes.statusCode).toBe(201);
    expect(startRes.body.checkout.url).toMatch(/^https:\/\/checkout\.stripe\.com\//);
    expect(reqDoc.hoursActive).toBe(false);

    // Stripe reports a failure -> remains unpaid & retryable, even if the browser claims success
    jest.spyOn(FinancialRecord, 'findOne').mockImplementation(() => query({
      _id: RECORD_ID, request: REQUEST_ID, student: STUDENT_ID, method: 'Gateway', status: 'Pending', amount: 1600, gatewayReference: 'cs_test_record1',
    }));
    mockStripeOutcome.value = 'failure';
    jest.spyOn(FinancialRecord, 'findOneAndUpdate').mockResolvedValueOnce({
      _id: RECORD_ID,
      request: REQUEST_ID,
      option: 'Pay now',
      method: 'Gateway',
      amount: 1600,
      status: 'Failed',
      reference: 'TXN-SBX1',
    });
    const failRes = await request(app)
      .post(`/api/extra-hours-requests/${REQUEST_ID}/settle/gateway/complete`)
      .set('Authorization', studentToken())
      .send({ recordId: RECORD_ID, outcome: 'success' });
    expect(failRes.statusCode).toBe(200);
    expect(reqDoc.hoursActive).toBe(false);
    expect(reqDoc.settlement.status).toBe('Failed');

    // Retry and succeed -> activates hours
    jest.spyOn(FinancialRecord, 'findOneAndUpdate').mockResolvedValueOnce({
      _id: RECORD_ID,
      request: REQUEST_ID,
      option: 'Pay now',
      method: 'Gateway',
      amount: 1600,
      status: 'Paid',
      paidAt: new Date(),
      reference: 'TXN-SBX2',
    });
    jest.spyOn(ExtraHoursRequest, 'findOneAndUpdate').mockReturnValueOnce(query({ ...reqDoc, hoursActive: true, settlement: { option: 'Pay now', status: 'Paid' } }));
    jest.spyOn(AdvisingScheduleDraft, 'findOne').mockImplementation(() => query({ _id: DRAFT_ID, status: 'Draft', processedAt: null }));
    jest.spyOn(AdvisingScheduleDraft, 'updateOne').mockResolvedValue({ modifiedCount: 1 });
    jest.spyOn(Course, 'find').mockImplementation(() => query([{ _id: COURSE_ID, code: 'CSEN 901', name: 'Advanced AI', type: 'core', creditHours: 2 }]));
    mockStripeOutcome.value = 'success';

    const successRes = await request(app)
      .post(`/api/extra-hours-requests/${REQUEST_ID}/settle/gateway/complete`)
      .set('Authorization', studentToken())
      .send({ recordId: RECORD_ID });
    expect(successRes.statusCode).toBe(200);
    expect(successRes.body.activation.applied).toBe(true);
  });

  it('4. Defer to next university installment creates Outstanding record, activates hours, does not charge wallet, and prevents duplicate confirmation', async () => {
    const reqDoc = baseApprovedRequest();
    let claimed = false;

    jest.spyOn(User, 'findById').mockImplementation(() => query(studentUser));
    jest.spyOn(ExtraHoursRequest, 'findOne').mockImplementation(() => query(reqDoc));
    jest.spyOn(FinancialRecord, 'find').mockImplementation(() => query([]));
    jest.spyOn(FinancialRecord, 'updateMany').mockResolvedValue({ modifiedCount: 0 });
    jest.spyOn(ExtraHoursRequest, 'findOneAndUpdate').mockImplementation(() => {
      if (claimed) return query(null);
      claimed = true;
      reqDoc.hoursActive = true;
      reqDoc.settlement = { option: 'Next installment', status: 'Deferred to Next Installment' };
      return query(reqDoc);
    });
    const walletUpdateSpy = jest.spyOn(User, 'findOneAndUpdate');
    jest.spyOn(FinancialRecord, 'create').mockImplementation(async (doc) => ({ _id: RECORD_ID, reference: 'DEF-TEST1', ...doc }));
    jest.spyOn(AdvisingScheduleDraft, 'findOne').mockImplementation(() => query({ _id: DRAFT_ID, status: 'Draft', processedAt: null }));
    jest.spyOn(AdvisingScheduleDraft, 'updateOne').mockResolvedValue({ modifiedCount: 1 });
    jest.spyOn(Course, 'find').mockImplementation(() => query([{ _id: COURSE_ID, code: 'CSEN 901', name: 'Advanced AI', type: 'core', creditHours: 2 }]));

    const deferRes = await request(app)
      .post(`/api/extra-hours-requests/${REQUEST_ID}/settle/installment`)
      .set('Authorization', studentToken())
      .send({ confirm: true });

    expect(deferRes.statusCode).toBe(201);
    expect(deferRes.body.record).toMatchObject({
      option: 'Next installment',
      status: 'Outstanding',
      installment: 'Spring 2026/2027 installment',
    });
    expect(deferRes.body.activation.applied).toBe(true);
    expect(walletUpdateSpy).not.toHaveBeenCalled();

    // Duplicate confirmation blocked
    const dupRes = await request(app)
      .post(`/api/extra-hours-requests/${REQUEST_ID}/settle/installment`)
      .set('Authorization', studentToken())
      .send({ confirm: true });
    expect(dupRes.statusCode).toBe(409);
  });

  it('6. Receipt endpoint distinguishes Paid Receipt from Deferred-Payment Confirmation (both JSON and HTML download)', async () => {
    const reqDoc = baseApprovedRequest();
    jest.spyOn(User, 'findById').mockImplementation(() => query(studentUser));
    jest.spyOn(ExtraHoursRequest, 'findOne').mockImplementation(() => query(reqDoc));

    // Paid receipt
    jest.spyOn(FinancialRecord, 'find').mockImplementation(() =>
      query([{ _id: RECORD_ID, option: 'Pay now', method: 'Gateway', amount: 1600, status: 'Paid', paidAt: new Date(), reference: 'TXN-R1' }])
    );
    const paidJson = await request(app)
      .get(`/api/extra-hours-requests/${REQUEST_ID}/receipt`)
      .set('Authorization', studentToken());
    expect(paidJson.statusCode).toBe(200);
    expect(paidJson.body.receipt).toMatchObject({
      kind: 'paid_receipt',
      title: 'Paid Receipt',
      paymentMethod: 'Gateway',
      transactionReference: 'TXN-R1',
      amountPaid: 1600,
    });

    // Deferred-payment confirmation
    jest.spyOn(FinancialRecord, 'find').mockImplementation(() =>
      query([{ _id: RECORD_ID, option: 'Next installment', amount: 1600, status: 'Outstanding', installment: 'Spring 2026/2027 installment', deferredAt: new Date(), reference: 'DEF-R1' }])
    );
    const defJson = await request(app)
      .get(`/api/extra-hours-requests/${REQUEST_ID}/receipt`)
      .set('Authorization', studentToken());
    expect(defJson.statusCode).toBe(200);
    expect(defJson.body.receipt).toMatchObject({
      kind: 'deferred_confirmation',
      title: 'Deferred-Payment Confirmation',
      relatedInstallment: 'Spring 2026/2027 installment',
      amountDue: 1600,
    });
    expect(defJson.body.receipt.notice).toMatch(/NOT a paid receipt/i);

    const defHtml = await request(app)
      .get(`/api/extra-hours-requests/${REQUEST_ID}/receipt?format=html`)
      .set('Authorization', studentToken());
    expect(defHtml.statusCode).toBe(200);
    expect(defHtml.headers['content-disposition']).toContain('deferred-payment-confirmation-DEF-R1.html');
    expect(defHtml.text).toContain('Deferred-Payment Confirmation');
    expect(defHtml.text).toContain('NOT a paid receipt');
  });

  it('7. Extra-hours payment and deferred-charge history returns course details, settlement option, and status', async () => {
    jest.spyOn(User, 'findById').mockImplementation(() => query(studentUser));
    jest.spyOn(FinancialRecord, 'find').mockImplementation(() =>
      query([
        {
          _id: RECORD_ID,
          request: { _id: REQUEST_ID, code: 'EHR-TEST001', items: [{ code: 'CSEN 901', name: 'Advanced AI', creditHours: 2 }], requestedHours: 2, totalCost: 1600 },
          requestCode: 'EHR-TEST001',
          amount: 1600,
          option: 'Next installment',
          method: null,
          reference: 'DEF-R1',
          installment: 'Spring 2026/2027 installment',
          status: 'Outstanding',
          relevantDate: new Date(),
        },
      ])
    );

    const res = await request(app)
      .get('/api/financial-records/mine')
      .set('Authorization', studentToken());

    expect(res.statusCode).toBe(200);
    expect(res.body.records[0]).toMatchObject({
      requestCode: 'EHR-TEST001',
      option: 'Next installment',
      status: 'Outstanding',
      installment: 'Spring 2026/2027 installment',
      requestedHours: 2,
      requestTotal: 1600,
    });
  });

  it('8. Coordinator receives notifications with metadata for all 5 Coordinator action triggers including financial reversal', async () => {
    jest.spyOn(User, 'find').mockImplementation(() => query([{ _id: COORD_ID }]));

    const expectedKinds = [
      ['graduation_plan', NOTIFICATION_CATEGORIES.COORDINATOR_GRADUATION_PLAN, 'graduation_plan'],
      ['exit_exam', NOTIFICATION_CATEGORIES.COORDINATOR_EXIT_EXAM, 'exit_exam_request'],
      ['course_removal', NOTIFICATION_CATEGORIES.COORDINATOR_COURSE_REMOVAL, 'mandatory_course_removal_request'],
      ['extra_hours', NOTIFICATION_CATEGORIES.COORDINATOR_EXTRA_HOURS, 'extra_hours_request'],
      ['financial_reversal', NOTIFICATION_CATEGORIES.COORDINATOR_FINANCIAL_REVERSAL, 'financial_reversal_request'],
    ];

    for (const [kind, category, entityType] of expectedKinds) {
      await notifyCoordinators(kind, studentUser, { entityId: REQUEST_ID, detail: 'CSEN 901' });
      expect(Notification.insertMany).toHaveBeenLastCalledWith([
        expect.objectContaining({
          user: COORD_ID,
          category,
          type: 'warning',
          meta: expect.objectContaining({
            entityType,
            entityId: REQUEST_ID,
            studentName: 'Karim Mostafa',
            studentId: '64-20007',
          }),
        }),
      ]);
    }

    // Also test the financial reversal request endpoint triggers Coordinator notification
    jest.spyOn(User, 'findById').mockImplementation(() => query(studentUser));
    jest.spyOn(FinancialRecord, 'findOne').mockImplementation(() =>
      query({ _id: RECORD_ID, request: REQUEST_ID, requestCode: 'EHR-TEST001', reference: 'TXN-1', student: STUDENT_ID, amount: 1600, status: 'Paid' })
    );
    jest.spyOn(FinancialReversalRequest, 'exists').mockResolvedValue(null);
    jest.spyOn(FinancialReversalRequest, 'create').mockResolvedValue({ _id: '507f191e810c19729de86199', kind: 'Refund', status: 'Pending' });

    const revRes = await request(app)
      .post(`/api/extra-hours-requests/records/${RECORD_ID}/reversal-request`)
      .set('Authorization', studentToken())
      .send({ reason: 'Dropped the extra course before deadline.' });

    expect(revRes.statusCode).toBe(201);
    expect(Notification.insertMany).toHaveBeenLastCalledWith([
      expect.objectContaining({
        user: COORD_ID,
        category: NOTIFICATION_CATEGORIES.COORDINATOR_FINANCIAL_REVERSAL,
      }),
    ]);
  });
});
