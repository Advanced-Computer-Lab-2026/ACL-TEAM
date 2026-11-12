// Demo extra-hours requests and financial records for reqs 98-102 (Member 6), so the
// Financial records page can be tested before the real request / payment flow exists.
// Run from server/:  node scripts/seedFinancialRecordsDemo.js
// Only touches its own data: every demo request code starts with "EHR-DEMO-" and every
// demo record reference with "TXN-DEMO-" or "DEF-DEMO-". Running it again replaces them.
// Add --remove to delete the demo data without adding it again.
require('dotenv').config();
const mongoose = require('mongoose');
const connectDB = require('../src/config/db');
const Course = require('../src/models/Course');
const User = require('../src/models/User');
const ExtraHoursRequest = require('../src/models/ExtraHoursRequest');
const FinancialRecord = require('../src/models/FinancialRecord');
const WalletTransaction = require('../src/models/WalletTransaction');
const ROLES = require('../src/constants/roles');

const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (n) => new Date(Date.now() - n * DAY);

const removeDemo = async () => {
  const requests = await ExtraHoursRequest.find({ code: /^EHR-DEMO-/ }).select('_id');
  const records = await FinancialRecord.deleteMany({ request: { $in: requests.map((r) => r._id) } });
  const wallet = await WalletTransaction.deleteMany({ reference: /^(TXN|DEF)-DEMO-/ });
  const reqs = await ExtraHoursRequest.deleteMany({ code: /^EHR-DEMO-/ });
  return { requests: reqs.deletedCount, records: records.deletedCount, wallet: wallet.deletedCount };
};

(async () => {
  try {
    await connectDB();
    const removed = await removeDemo();
    console.log(`Removed old demo data: ${removed.requests} requests, ${removed.records} records, ${removed.wallet} wallet transactions.`);
    if (process.argv.includes('--remove')) return;

    const [students, admin, coordinator] = await Promise.all([
      // The real request flow refuses probation students (req 83); demo records only fill the list,
      // so any advising student is used and their real standing is noted in the eligibility.
      User.find({ role: ROLES.ADVISING_STUDENT }).sort({ studentId: 1 }).limit(5),
      User.findOne({ role: ROLES.ADMINISTRATOR }),
      User.findOne({ role: ROLES.COORDINATOR }),
    ]);
    const advisors = await User.find({ _id: { $in: students.map((s) => s.advisor).filter(Boolean) } });
    const courses = await Course.find({ creditHours: { $gte: 2, $lte: 6 } }).sort({ code: 1 }).limit(10);
    if (!students.length || !coordinator || !admin || courses.length < 6) {
      console.log('Not enough seeded data (need advising students, a coordinator, an admin and courses). Run the main seed first.');
      return;
    }
    const advisorOf = (s) => advisors.find((a) => String(a._id) === String(s.advisor)) || advisors[0] || coordinator;
    const item = (c, repeated = false) => ({ course: c._id, code: c.code, name: c.name, creditHours: c.creditHours, repeated });

    // One approved request per scenario
    const pick = (i) => students[i % students.length];
    const scenarios = [
      { student: pick(0), items: [item(courses[0], true)], option: 'Pay now', settlement: 'Paid', when: 20 },
      { student: pick(1), items: [item(courses[1]), item(courses[2])], option: 'Pay now', settlement: 'Paid', when: 15 },
      { student: pick(2), items: [item(courses[3])], option: 'Pay now', settlement: 'Awaiting Payment Choice', when: 3 },
      { student: pick(3), items: [item(courses[4], true)], option: 'Next installment', settlement: 'Deferred to Next Installment', when: 10 },
      { student: pick(4), items: [item(courses[5])], option: 'Pay now', settlement: 'Refunded', when: 25 },
      { student: pick(0), items: [item(courses[2])], option: 'Next installment', settlement: 'Cancelled', when: 30 },
    ];

    const requests = [];
    for (const [i, s] of scenarios.entries()) {
      const advisor = advisorOf(s.student);
      requests.push(await ExtraHoursRequest.create({
        code: `EHR-DEMO-${String(i + 1).padStart(3, '0')}`,
        student: s.student._id,
        advisor: advisor._id,
        items: s.items,
        eligibility: { onProbation: s.student.academicStanding === 'Probation', graduatingWithinYear: i % 2 === 0, passed: true, notes: ['Demo data, not a real eligibility check'] },
        decision: { status: 'Approved', note: 'Demo approval', by: coordinator._id, at: daysAgo(s.when + 1) },
        settlement: { option: s.settlement === 'Awaiting Payment Choice' ? null : s.option, status: s.settlement },
        hoursActive: ['Paid', 'Deferred to Next Installment'].includes(s.settlement),
        history: [
          { action: 'Submitted', by: advisor._id, at: daysAgo(s.when + 2) },
          { action: 'Approved', by: coordinator._id, at: daysAgo(s.when + 1) },
        ],
        createdAt: daysAgo(s.when + 2),
      }));
    }

    const rec = (r, over) => ({ request: r._id, requestCode: r.code, student: r.student, amount: r.totalCost, ...over });
    const [paidWallet, paidAfterRetry, pending, deferred, refunded, cancelled] = requests;
    const records = [
      rec(paidWallet, { option: 'Pay now', method: 'Wallet', reference: 'TXN-DEMO-001', status: 'Paid', paidAt: daysAgo(19), createdAt: daysAgo(19) }),
      rec(paidAfterRetry, { option: 'Pay now', method: 'Gateway', reference: 'TXN-DEMO-002', gatewayReference: 'sandbox_ch_demo_002', status: 'Failed', failedAt: daysAgo(14), createdAt: daysAgo(14) }),
      rec(paidAfterRetry, { option: 'Pay now', method: 'Gateway', reference: 'TXN-DEMO-003', gatewayReference: 'sandbox_ch_demo_003', status: 'Paid', paidAt: daysAgo(13), createdAt: daysAgo(13) }),
      rec(pending, { option: 'Pay now', method: 'Gateway', reference: 'TXN-DEMO-004', gatewayReference: 'sandbox_ch_demo_004', status: 'Pending', createdAt: daysAgo(1) }),
      rec(deferred, { option: 'Next installment', reference: 'DEF-DEMO-001', installment: 'Spring 2026/2027 installment', status: 'Outstanding', deferredAt: daysAgo(9), createdAt: daysAgo(9) }),
      rec(refunded, { option: 'Pay now', method: 'Wallet', reference: 'TXN-DEMO-005', status: 'Refunded', paidAt: daysAgo(24), refundedAt: daysAgo(5), createdAt: daysAgo(24),
        reversal: { kind: 'Refund', reason: 'Course dropped before teaching started (demo)', by: admin._id, at: daysAgo(5) } }),
      rec(cancelled, { option: 'Next installment', reference: 'DEF-DEMO-002', installment: 'Spring 2026/2027 installment', status: 'Cancelled', deferredAt: daysAgo(29), cancelledAt: daysAgo(6), createdAt: daysAgo(29),
        reversal: { kind: 'Cancellation', reason: 'Extra hours no longer needed (demo)', by: admin._id, at: daysAgo(6) } }),
    ];
    await FinancialRecord.insertMany(records);

    console.log(`Added ${requests.length} demo extra-hours requests and ${records.length} financial records (codes EHR-DEMO-*, references TXN-DEMO-* / DEF-DEMO-*).`);
    console.log('Remove them with: node scripts/seedFinancialRecordsDemo.js --remove');
  } catch (err) {
    console.error('Demo financial records failed:', err.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
})();
