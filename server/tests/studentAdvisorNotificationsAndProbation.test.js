const request = require('supertest');
const jwt = require('jsonwebtoken');
const nodemailer = require('nodemailer');

jest.mock('nodemailer', () => ({ createTransport: jest.fn() }));
const sendMail = jest.fn().mockResolvedValue({});
nodemailer.createTransport.mockReturnValue({ sendMail });

Object.assign(process.env, {
  JWT_SECRET: 'test-secret',
  SMTP_HOST: 'smtp.example.com',
  SMTP_PORT: '587',
  EMAIL_FROM: 'advising@guc.edu.eg',
  SMTP_USER: 'advising@guc.edu.eg',
  SMTP_PASSWORD: 'app-password',
});

const User = require('../src/models/User');
const Notification = require('../src/models/Notification');
const SlotChangeRequest = require('../src/models/SlotChangeRequest');
const StandardScheduleGroup = require('../src/models/StandardScheduleGroup');
const Term = require('../src/models/Term');
const CourseRegistration = require('../src/models/CourseRegistration');
const AdvisingScheduleDraft = require('../src/models/AdvisingScheduleDraft');
const WalletTransaction = require('../src/models/WalletTransaction');
const WorkflowAction = require('../src/models/WorkflowAction');
const ROLES = require('../src/constants/roles');
const { NOTIFICATION_CATEGORIES } = require('../src/constants/notifications');
const {
  notifyScheduleSwap,
  notifyAdvisingScheduleReview,
  notifySlotChangeDecision,
  notifyScheduleProcessingOrReopening,
  notifyExtraHoursDecision,
  notifyPaymentSettlement,
  notifyGraduationOrExitExamDecision,
  notifyAdvisorStudentAssigned,
  notifyAdvisorSlotChangeSubmitted,
  notifyAdvisorSlotChangeWithdrawn,
} = require('../src/services/notificationService');
const {
  evaluateConsecutiveProbation,
  checkAndSendProbationTerminationWarning,
  resetProbationWarningCache,
} = require('../src/services/probationWarningService');
const {
  sendProbationTerminationWarningEmail,
  resetTransporter,
} = require('../src/services/emailService');
const app = require('../src/app');

const ADVISOR_ID = '64b0000000000000000000a1';
const OTHER_ADVISOR_ID = '64b0000000000000000000a2';
const COORD_ID = '64b0000000000000000000c1';
const ADVISING_STUDENT_ID = '64b0000000000000000000b1';
const NORMAL_STUDENT_ID = '64b0000000000000000000b2';
const OTHER_STUDENT_ID = '64b0000000000000000000b3';
const SLOT_REQ_ID = '64b0000000000000000000d1';
const GROUP_ID = '64b0000000000000000000e1';
const TERM_ID = '64b0000000000000000000f1';

const query = (doc) => {
  const q = {
    select: () => q,
    populate: () => q,
    sort: () => q,
    lean: () => Promise.resolve(doc),
    then: (ok, fail) => Promise.resolve(doc).then(ok, fail),
  };
  return q;
};

describe('Req 1, 2, 3: Student Notifications, Probation Termination Warning Email, and Advisor Notifications', () => {
  let advisor;
  let otherAdvisor;
  let coordinator;
  let advisingStudent;
  let normalStudent;

  beforeEach(() => {
    jest.restoreAllMocks();
    jest.spyOn(WorkflowAction, 'create').mockImplementation(async (doc) => doc);
    sendMail.mockClear();
    resetProbationWarningCache();

    advisor = {
      _id: ADVISOR_ID,
      fullName: 'Dr. Laila Mansour',
      email: 'laila.mansour@guc.edu.eg',
      role: ROLES.ADVISOR,
      isActive: true,
    };
    otherAdvisor = {
      _id: OTHER_ADVISOR_ID,
      fullName: 'Dr. Khaled Nasr',
      email: 'khaled.nasr@guc.edu.eg',
      role: ROLES.ADVISOR,
      isActive: true,
    };
    coordinator = {
      _id: COORD_ID,
      fullName: 'Coordinator User',
      email: 'coordinator@guc.edu.eg',
      role: ROLES.COORDINATOR,
      isActive: true,
    };
    advisingStudent = {
      _id: ADVISING_STUDENT_ID,
      studentId: '64-20001',
      fullName: 'Omar Hassan',
      email: 'omar.hassan@student.guc.edu.eg',
      role: ROLES.ADVISING_STUDENT,
      major: 'CS',
      currentSemester: 5,
      gpa: 3.8,
      academicStanding: 'Probation',
      advisor: ADVISOR_ID,
      walletBalance: 1500,
      isActive: true,
    };
    normalStudent = {
      _id: NORMAL_STUDENT_ID,
      studentId: '64-30001',
      fullName: 'Rana Khaled',
      email: 'rana.khaled@student.guc.edu.eg',
      role: ROLES.NORMAL_STUDENT,
      major: 'CS',
      currentSemester: 3,
      gpa: 2.1,
      academicStanding: 'Good Academic Standing',
      isActive: true,
    };

    jest.spyOn(Notification, 'insertMany').mockImplementation(async (docs) => docs);
    jest.spyOn(User, 'updateOne').mockResolvedValue({ modifiedCount: 1 });
  });

  describe('1. Student Notifications (Normal & Advising Students) & Strict Role/Ownership Rules', () => {
    it('sends open and completed group-based schedule swap notifications ONLY to Normal Students', async () => {
      await notifyScheduleSwap(normalStudent, { status: 'open', groupName: 'CS Semester 3 B' });
      await notifyScheduleSwap(normalStudent, { status: 'completed', groupName: 'CS Semester 3 B' });

      // Must reject Advising Students for group-based schedule swaps
      const blocked = await notifyScheduleSwap(advisingStudent, { status: 'open', groupName: 'CS Semester 5 B' });
      expect(blocked).toEqual([]);

      // Must reject cross-student record mismatch
      const crossLeak = await notifyScheduleSwap(normalStudent, {
        status: 'completed',
        groupName: 'CS Semester 3 B',
        recordStudentId: OTHER_STUDENT_ID,
      });
      expect(crossLeak).toEqual([]);

      expect(Notification.insertMany).toHaveBeenCalledTimes(2);
      expect(Notification.insertMany.mock.calls[0][0][0]).toMatchObject({
        user: NORMAL_STUDENT_ID,
        category: NOTIFICATION_CATEGORIES.SCHEDULE_SWAP,
        type: 'info',
      });
      expect(Notification.insertMany.mock.calls[1][0][0]).toMatchObject({
        user: NORMAL_STUDENT_ID,
        category: NOTIFICATION_CATEGORIES.SCHEDULE_SWAP,
        type: 'success',
      });
    });

    it('sends advising schedule review and slot-change decision notifications ONLY to Advising Students', async () => {
      await notifyAdvisingScheduleReview(advisingStudent, { status: 'Ready for Student Review', note: 'Check Monday lab' });
      await notifySlotChangeDecision(advisingStudent, {
        courseCode: 'CSEN 501',
        slotType: 'Tutorial',
        toGroupNumber: 2,
        decision: 'Approved',
      });

      // Normal Students must never receive advising schedule review or slot-change decision notifications
      expect(await notifyAdvisingScheduleReview(normalStudent, { status: 'Ready for Student Review' })).toEqual([]);
      expect(await notifySlotChangeDecision(normalStudent, { courseCode: 'CSEN 301', decision: 'Approved' })).toEqual([]);

      expect(Notification.insertMany).toHaveBeenCalledTimes(2);
      expect(Notification.insertMany.mock.calls[0][0][0]).toMatchObject({
        user: ADVISING_STUDENT_ID,
        category: NOTIFICATION_CATEGORIES.ADVISING_SCHEDULE_REVIEW,
      });
      expect(Notification.insertMany.mock.calls[1][0][0]).toMatchObject({
        user: ADVISING_STUDENT_ID,
        category: NOTIFICATION_CATEGORIES.SLOT_CHANGE_DECISION,
        type: 'success',
      });
    });

    it('sends schedule processing to both student types, and schedule reopening ONLY to Advising Students', async () => {
      await notifyScheduleProcessingOrReopening(normalStudent, { action: 'processed', groupName: 'CS Semester 3 A' });
      await notifyScheduleProcessingOrReopening(advisingStudent, { action: 'processed' });
      await notifyScheduleProcessingOrReopening(advisingStudent, { action: 'reopened', reason: 'Update tutorial group' });

      // Normal students cannot receive schedule reopening notifications
      expect(await notifyScheduleProcessingOrReopening(normalStudent, { action: 'reopened' })).toEqual([]);

      expect(Notification.insertMany).toHaveBeenCalledTimes(3);
      expect(Notification.insertMany.mock.calls[2][0][0]).toMatchObject({
        user: ADVISING_STUDENT_ID,
        category: NOTIFICATION_CATEGORIES.SCHEDULE_REOPENING,
        type: 'warning',
      });
    });

    it('sends extra-hours, payments, deferred charges, refunds, graduation-plan, and exit-exam notifications ONLY to the owning Advising Student', async () => {
      await notifyExtraHoursDecision(advisingStudent, { requestedHours: 26, decision: 'Approved' });
      await notifyPaymentSettlement(advisingStudent, { eventType: 'payment', amount: 500, balanceAfter: 1000 });
      await notifyPaymentSettlement(advisingStudent, { eventType: 'deferred_charge', amount: 1200 });
      await notifyPaymentSettlement(advisingStudent, { eventType: 'refund', amount: 300, balanceAfter: 1300 });
      await notifyGraduationOrExitExamDecision(advisingStudent, { decisionType: 'graduation_plan', decision: 'Approved' });
      await notifyGraduationOrExitExamDecision(advisingStudent, { decisionType: 'exit_exam', decision: 'Passed' });

      // Strict check: Normal Students never receive any of these
      expect(await notifyExtraHoursDecision(normalStudent, { decision: 'Approved' })).toEqual([]);
      expect(await notifyPaymentSettlement(normalStudent, { eventType: 'payment', amount: 500 })).toEqual([]);
      expect(await notifyPaymentSettlement(normalStudent, { eventType: 'deferred_charge', amount: 500 })).toEqual([]);
      expect(await notifyPaymentSettlement(normalStudent, { eventType: 'refund', amount: 500 })).toEqual([]);
      expect(await notifyGraduationOrExitExamDecision(normalStudent, { decisionType: 'graduation_plan', decision: 'Approved' })).toEqual([]);
      expect(await notifyGraduationOrExitExamDecision(normalStudent, { decisionType: 'exit_exam', decision: 'Passed' })).toEqual([]);

      // Strict check: cross-student ownership leak is blocked
      expect(
        await notifyExtraHoursDecision(advisingStudent, {
          decision: 'Approved',
          recordStudentId: OTHER_STUDENT_ID,
        })
      ).toEqual([]);

      expect(Notification.insertMany).toHaveBeenCalledTimes(6);
      const categories = Notification.insertMany.mock.calls.map((call) => call[0][0].category);
      expect(categories).toEqual([
        NOTIFICATION_CATEGORIES.EXTRA_HOURS_DECISION,
        NOTIFICATION_CATEGORIES.PAYMENT,
        NOTIFICATION_CATEGORIES.DEFERRED_CHARGE,
        NOTIFICATION_CATEGORIES.REFUND,
        NOTIFICATION_CATEGORIES.GRADUATION_PLAN_DECISION,
        NOTIFICATION_CATEGORIES.EXIT_EXAM_DECISION,
      ]);
    });

    it('filters out any incompatible role category on GET /api/notifications', async () => {
      jest.spyOn(User, 'findById').mockImplementation(() => query(normalStudent));
      jest.spyOn(Notification, 'find').mockReturnValue({
        sort: () => ({
          lean: () =>
            Promise.resolve([
              { _id: '1', user: NORMAL_STUDENT_ID, message: 'Swap open', category: 'schedule_swap', read: false },
              { _id: '2', user: NORMAL_STUDENT_ID, message: 'Leaked advising', category: 'extra_hours_decision', read: false },
            ]),
        }),
      });

      const token = `Bearer ${jwt.sign({ id: NORMAL_STUDENT_ID }, process.env.JWT_SECRET)}`;
      const res = await request(app).get('/api/notifications').set('Authorization', token);
      expect(res.statusCode).toBe(200);
      expect(res.body).toHaveLength(1);
      expect(res.body[0].category).toBe('schedule_swap');
    });
  });

  describe('2. Probation Termination Warning Email (Advising Students)', () => {
    const buildTwoTermProbationHistory = () => [
      {
        academicResult: 'failed',
        grade: 'D',
        term: { _id: 't1', name: 'Winter', academicYear: '2025/2026', termStart: new Date('2025-09-01') },
        offering: { course: { code: 'CSEN 301', creditHours: 4 } },
      },
      {
        academicResult: 'passed',
        grade: 'D',
        term: { _id: 't2', name: 'Spring', academicYear: '2025/2026', termStart: new Date('2026-02-01') },
        offering: { course: { code: 'CSEN 401', creditHours: 4 } },
      },
    ];

    it('detects two consecutive semesters on probation and sends the warning email to @student.guc.edu.eg', async () => {
      const history = buildTwoTermProbationHistory();
      const result = await checkAndSendProbationTerminationWarning(advisingStudent, history);

      expect(result.qualifiesForTerminationWarning).toBe(true);
      expect(result.consecutiveProbationSemesters).toBe(2);
      expect(result.sent).toBe(true);
      expect(sendMail).toHaveBeenCalledTimes(1);

      const mail = sendMail.mock.calls[0][0];
      expect(mail.to).toBe('omar.hassan@student.guc.edu.eg');
      expect(mail.subject).toMatch(/Probation Termination Warning/i);
      expect(mail.text).toMatch(/two consecutive semesters on academic probation/i);
      expect(mail.text).toMatch(/if you do not leave probation in the following semester, you may be exposed to termination from the university/i);
    });

    it('is idempotent and does NOT send duplicate warning emails for the same evaluation cycle', async () => {
      const history = buildTwoTermProbationHistory();

      const first = await checkAndSendProbationTerminationWarning(advisingStudent, history);
      const second = await checkAndSendProbationTerminationWarning(advisingStudent, history);

      expect(first.sent).toBe(true);
      expect(second.sent).toBe(false);
      expect(second.alreadySent).toBe(true);
      expect(sendMail).toHaveBeenCalledTimes(1);
    });

    it('does NOT send a warning when the student has only 1 semester on probation', async () => {
      const oneTermProbationHistory = [
        {
          academicResult: 'passed',
          grade: 'B',
          term: { _id: 't1', name: 'Winter', academicYear: '2025/2026', termStart: new Date('2025-09-01') },
          offering: { course: { code: 'CSEN 301', creditHours: 4 } },
        },
        {
          academicResult: 'failed',
          grade: 'F',
          term: { _id: 't2', name: 'Spring', academicYear: '2025/2026', termStart: new Date('2026-02-01') },
          offering: { course: { code: 'CSEN 401', creditHours: 8 } },
        },
      ];

      const evaluation = evaluateConsecutiveProbation(advisingStudent, oneTermProbationHistory);
      expect(evaluation.consecutiveProbationSemesters).toBe(1);
      expect(evaluation.qualifiesForTerminationWarning).toBe(false);

      const result = await checkAndSendProbationTerminationWarning(advisingStudent, oneTermProbationHistory);
      expect(result.sent).toBe(false);
      expect(sendMail).not.toHaveBeenCalled();
    });

    it('refuses to send probation warning to non-@student.guc.edu.eg email addresses', async () => {
      const history = buildTwoTermProbationHistory();
      const nonGucStudent = { ...advisingStudent, email: 'omar.hassan@gmail.com' };

      const result = await checkAndSendProbationTerminationWarning(nonGucStudent, history);
      expect(result.sent).toBe(false);
      expect(result.error).toMatch(/@student\.guc\.edu\.eg/i);
      expect(sendMail).not.toHaveBeenCalled();
    });

    it('configures tls.rejectUnauthorized based on NODE_ENV and falls back to console logging with { success: true, mocked: true } on transport errors in development', async () => {
      resetTransporter();
      nodemailer.createTransport.mockClear();
      sendMail.mockRejectedValueOnce(new Error('self-signed certificate in certificate chain'));

      const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const logSpy = jest.spyOn(console, 'log').mockImplementation(() => {});

      const dispatch = await sendProbationTerminationWarningEmail(advisingStudent, {
        terms: ['Winter 2025/2026', 'Spring 2025/2026'],
      });

      expect(nodemailer.createTransport).toHaveBeenCalledWith(
        expect.objectContaining({
          tls: { rejectUnauthorized: false },
        })
      );
      expect(dispatch).toEqual({ success: true, mocked: true });
      expect(logSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          recipient: 'omar.hassan@student.guc.edu.eg',
          subject: expect.stringMatching(/Probation Termination Warning/i),
          body: expect.stringMatching(/termination from the university/i),
        })
      );

      warnSpy.mockRestore();
      logSpy.mockRestore();
    });
  });

  describe('3. Advisor Notifications (Student Assignment, Slot-Change Submit & Withdraw)', () => {
    it('notifies the advisor when an advising student is assigned to them', async () => {
      await notifyAdvisorStudentAssigned(advisor, advisingStudent, otherAdvisor);

      expect(Notification.insertMany).toHaveBeenCalledTimes(1);
      const inserted = Notification.insertMany.mock.calls[0][0];
      expect(inserted).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            user: ADVISOR_ID,
            category: NOTIFICATION_CATEGORIES.STUDENT_ASSIGNED,
            type: 'success',
          }),
          expect.objectContaining({
            user: OTHER_ADVISOR_ID,
            category: NOTIFICATION_CATEGORIES.STUDENT_ASSIGNED,
            type: 'warning',
          }),
        ])
      );
    });

    it('notifies ONLY the assigned advisor when an advising student submits or withdraws a slot-change request via API', async () => {
      jest.spyOn(User, 'findById').mockImplementation(() => query(advisingStudent));
      jest.spyOn(SlotChangeRequest, 'create').mockImplementation(async (doc) => ({ _id: SLOT_REQ_ID, ...doc }));
      jest.spyOn(SlotChangeRequest, 'findById').mockImplementation(async () => ({
        _id: SLOT_REQ_ID,
        student: ADVISING_STUDENT_ID,
        advisor: ADVISOR_ID,
        courseCode: 'CSEN 501',
        slotType: 'Tutorial',
        toGroupNumber: 2,
        status: 'Pending',
        save: jest.fn().mockResolvedValue(undefined),
      }));

      const token = `Bearer ${jwt.sign({ id: ADVISING_STUDENT_ID }, process.env.JWT_SECRET)}`;

      // 1. Submit slot-change request
      const submitRes = await request(app)
        .post('/api/schedules/slot-change-requests')
        .set('Authorization', token)
        .send({ courseCode: 'CSEN 501', slotType: 'Tutorial', toGroupNumber: 2, reason: 'Avoid clash' });

      expect(submitRes.statusCode).toBe(201);
      expect(Notification.insertMany).toHaveBeenLastCalledWith([
        expect.objectContaining({
          user: ADVISOR_ID,
          category: NOTIFICATION_CATEGORIES.SLOT_CHANGE_SUBMITTED,
          type: 'info',
          message: expect.stringContaining('Omar Hassan (64-20001) submitted a slot-change request for CSEN 501 · Tutorial · Group 2'),
        }),
      ]);

      // 2. Withdraw slot-change request
      const withdrawRes = await request(app)
        .delete(`/api/schedules/slot-change-requests/${SLOT_REQ_ID}`)
        .set('Authorization', token);

      expect(withdrawRes.statusCode).toBe(200);
      expect(Notification.insertMany).toHaveBeenLastCalledWith([
        expect.objectContaining({
          user: ADVISOR_ID,
          category: NOTIFICATION_CATEGORIES.SLOT_CHANGE_WITHDRAWN,
          type: 'warning',
          message: expect.stringContaining('Omar Hassan (64-20001) withdrew their slot-change request for CSEN 501 · Tutorial · Group 2'),
        }),
      ]);

      // 3. Unassigned advisor is never notified if mismatched
      const mismatched = await notifyAdvisorSlotChangeSubmitted(advisingStudent, {
        advisor: OTHER_ADVISOR_ID,
        courseCode: 'CSEN 501',
      });
      expect(mismatched).toEqual([]);
    });

    it('resolves the student fullName properly when req.user is a Mongoose Document or uses fallback name fields', async () => {
      const mongooseStudentDoc = new User({
        _id: ADVISING_STUDENT_ID,
        fullName: 'Omar Hassan',
        studentId: '64-20001',
        email: 'omar.hassan@student.guc.edu.eg',
        password: 'Password123!',
        role: ROLES.ADVISING_STUDENT,
        advisor: ADVISOR_ID,
        isActive: true,
      });

      jest.spyOn(User, 'findById').mockImplementation(() => query(mongooseStudentDoc));
      jest.spyOn(SlotChangeRequest, 'create').mockImplementation(async (doc) => ({ _id: SLOT_REQ_ID, ...doc }));
      jest.spyOn(SlotChangeRequest, 'findById').mockImplementation(async () => ({
        _id: SLOT_REQ_ID,
        student: ADVISING_STUDENT_ID,
        advisor: ADVISOR_ID,
        courseCode: 'CSEN 301',
        slotType: 'Tutorial',
        toGroupNumber: 2,
        status: 'Pending',
        save: jest.fn().mockResolvedValue(undefined),
      }));

      const token = `Bearer ${jwt.sign({ id: ADVISING_STUDENT_ID }, process.env.JWT_SECRET)}`;

      await request(app)
        .post('/api/schedules/slot-change-requests')
        .set('Authorization', token)
        .send({ courseCode: 'CSEN 301', slotType: 'Tutorial', toGroupNumber: 2 });

      expect(Notification.insertMany).toHaveBeenLastCalledWith([
        expect.objectContaining({
          message: 'Omar Hassan (64-20001) submitted a slot-change request for CSEN 301 · Tutorial · Group 2.',
        }),
      ]);

      await request(app)
        .delete(`/api/schedules/slot-change-requests/${SLOT_REQ_ID}`)
        .set('Authorization', token);

      expect(Notification.insertMany).toHaveBeenLastCalledWith([
        expect.objectContaining({
          message: 'Omar Hassan (64-20001) withdrew their slot-change request for CSEN 301 · Tutorial · Group 2.',
        }),
      ]);
    });

    it('lets the assigned advisor decide a slot-change request and notifies the Advising Student', async () => {
      jest.spyOn(User, 'findById').mockImplementation((id) =>
        query(String(id) === ADVISOR_ID ? advisor : advisingStudent)
      );
      jest.spyOn(SlotChangeRequest, 'findById').mockImplementation(async () => ({
        _id: SLOT_REQ_ID,
        student: ADVISING_STUDENT_ID,
        advisor: ADVISOR_ID,
        courseCode: 'CSEN 501',
        slotType: 'Tutorial',
        toGroupNumber: 2,
        status: 'Pending',
        save: jest.fn().mockResolvedValue(undefined),
      }));

      const token = `Bearer ${jwt.sign({ id: ADVISOR_ID }, process.env.JWT_SECRET)}`;
      const res = await request(app)
        .patch(`/api/schedules/slot-change-requests/${SLOT_REQ_ID}/decision`)
        .set('Authorization', token)
        .send({ decision: 'Approved', note: 'Moved to Tutorial Group 2.' });

      expect(res.statusCode).toBe(200);
      expect(Notification.insertMany).toHaveBeenCalledWith([
        expect.objectContaining({
          user: ADVISING_STUDENT_ID,
          category: NOTIFICATION_CATEGORIES.SLOT_CHANGE_DECISION,
          type: 'success',
        }),
      ]);
    });
  });

  describe('API Endpoints for Swap, Wallet Settlements, Schedule Review/Lifecycle, Extra-Hours, Graduation, and Probation Warning', () => {
    it('triggers Normal Student notification on POST /api/schedule-swaps', async () => {
      jest.spyOn(User, 'findById').mockImplementation(() => query(normalStudent));
      jest.spyOn(Term, 'findOne').mockReturnValue({
        sort: jest.fn().mockResolvedValue({
          _id: TERM_ID,
          name: 'Winter',
          academicYear: '2026/2027',
          swapDeadline: new Date('2027-12-31'),
          isBeforeDeadline: () => true,
        }),
      });
      jest.spyOn(StandardScheduleGroup, 'findOne').mockReturnValue(
        query({
          _id: GROUP_ID,
          name: 'CS Semester 3 B',
          groupNumber: 2,
          published: true,
          courses: [
            {
              offering: {
                _id: 'off1',
                published: true,
                course: { code: 'CSEN 301', name: 'SE' },
                slots: [{ _id: 's1', type: 'Lecture', groupNumber: 2, day: 'Sunday', startTime: '08:15', endTime: '09:45', room: 'H1', assignedCount: 1, maxCapacity: 20 }],
              },
              slotIds: ['s1'],
            },
          ],
        })
      );

      const token = `Bearer ${jwt.sign({ id: NORMAL_STUDENT_ID }, process.env.JWT_SECRET)}`;
      const res = await request(app)
        .post('/api/schedule-swaps')
        .set('Authorization', token)
        .send({ targetGroupId: GROUP_ID, status: 'completed' });

      expect(res.statusCode).toBe(200);
      expect(Notification.insertMany).toHaveBeenCalledWith([
        expect.objectContaining({
          user: NORMAL_STUDENT_ID,
          category: NOTIFICATION_CATEGORIES.SCHEDULE_SWAP,
          type: 'success',
        }),
      ]);
    });

    it('triggers Advising Student notifications on schedule-review, schedule-lifecycle, extra-hours-decision, graduation-decision, wallet, and probation-warning endpoints', async () => {
      jest.spyOn(User, 'findById').mockImplementation((id) =>
        query(String(id) === COORD_ID ? coordinator : { ...advisingStudent, save: jest.fn() })
      );
      jest.spyOn(AdvisingScheduleDraft, 'findOneAndUpdate').mockResolvedValue({});
      jest.spyOn(WalletTransaction, 'create').mockImplementation(async (tx) => tx);
      jest.spyOn(CourseRegistration, 'find').mockReturnValue(
        query([
          {
            academicResult: 'failed',
            grade: 'D',
            term: { _id: 't1', name: 'Winter', academicYear: '2025/2026', termStart: new Date('2025-09-01') },
            offering: { course: { code: 'CSEN 301', creditHours: 4 } },
          },
          {
            academicResult: 'passed',
            grade: 'D',
            term: { _id: 't2', name: 'Spring', academicYear: '2025/2026', termStart: new Date('2026-02-01') },
            offering: { course: { code: 'CSEN 401', creditHours: 4 } },
          },
        ])
      );

      const coordToken = `Bearer ${jwt.sign({ id: COORD_ID }, process.env.JWT_SECRET)}`;

      expect(
        (await request(app)
          .post(`/api/students/${ADVISING_STUDENT_ID}/schedule-review`)
          .set('Authorization', coordToken)
          .send({ status: 'Ready for Student Review' })).statusCode
      ).toBe(200);

      expect(
        (await request(app)
          .post(`/api/students/${ADVISING_STUDENT_ID}/schedule-lifecycle`)
          .set('Authorization', coordToken)
          .send({ action: 'reopened', reason: 'Fix lab slot' })).statusCode
      ).toBe(200);

      expect(
        (await request(app)
          .post(`/api/students/${ADVISING_STUDENT_ID}/extra-hours-decision`)
          .set('Authorization', coordToken)
          .send({ decision: 'Approved', requestedHours: 25 })).statusCode
      ).toBe(200);

      expect(
        (await request(app)
          .post(`/api/students/${ADVISING_STUDENT_ID}/graduation-decision`)
          .set('Authorization', coordToken)
          .send({ decisionType: 'exit_exam', decision: 'Passed' })).statusCode
      ).toBe(200);

      expect(
        (await request(app)
          .post('/api/wallet/settle')
          .set('Authorization', coordToken)
          .send({ studentId: ADVISING_STUDENT_ID, eventType: 'refund', amount: 400, reference: 'Dropped course' })).statusCode
      ).toBe(201);

      const probRes = await request(app)
        .post(`/api/students/${ADVISING_STUDENT_ID}/probation-warning`)
        .set('Authorization', coordToken);
      expect(probRes.statusCode).toBe(200);
      expect(probRes.body.sent).toBe(true);
      expect(sendMail).toHaveBeenCalledTimes(1);
    });
  });
});

