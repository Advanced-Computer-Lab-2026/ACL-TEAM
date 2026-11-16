// Exercise the full seed with real Mongoose validation and in-memory writes.
// No connection is opened and no real database is read or changed.
jest.mock('../src/config/db', () => jest.fn());
const User = require('../src/models/User');
const Course = require('../src/models/Course');
const Term = require('../src/models/Term');
const Offering = require('../src/models/CourseOffering');
const Registration = require('../src/models/CourseRegistration');
const Group = require('../src/models/StandardScheduleGroup');
const Advisor = require('../src/models/AdvisingSystemAdvisor');
const Notification = require('../src/models/Notification');
const SlotChangeRequest = require('../src/models/SlotChangeRequest');
const WalletTransaction = require('../src/models/WalletTransaction');
const GraduationPlan = require('../src/models/GraduationPlan');
const ExitExamDecision = require('../src/models/ExitExamDecision');
const ExtraHoursRequest = require('../src/models/ExtraHoursRequest');
const FinancialRecord = require('../src/models/FinancialRecord');
const FinancialReversalRequest = require('../src/models/FinancialReversalRequest');
const { numericGrade } = require('../src/constants/grading');
const { seed } = require('../src/seed');
jest.setTimeout(120000); // the full seed runs in beforeAll

const stored = new Map();
const models = [
  User, Course, Term, Offering, Registration, Group, Advisor, Notification,
  SlotChangeRequest, WalletTransaction, GraduationPlan, ExitExamDecision,
  ExtraHoursRequest, FinancialRecord, FinancialReversalRequest,
];
const rows = (model) => stored.get(model);
const byId = (model, id) => rows(model).find((row) => String(row._id) === String(id));
const courseOf = (registration) => byId(Course, byId(Offering, registration.offering).course);
const termOf = (registration) => byId(Term, registration.term);
const students = () => rows(User).filter((user) => user.studentId);
const resultsOf = (student) => rows(Registration).filter((row) => String(row.student) === String(student._id) && row.academicResult);
const currentOf = (student) => rows(Registration).filter((row) => String(row.student) === String(student._id) && !row.academicResult);

beforeAll(async () => {
  jest.spyOn(console, 'log').mockImplementation(() => {});
  for (const model of models) {
    stored.set(model, []);
    jest.spyOn(model, 'deleteMany').mockResolvedValue({ deletedCount: 0 });
    jest.spyOn(model, 'create').mockImplementation(async (values) => {
      const doc = new model(values);
      await doc.validate();
      rows(model).push(doc);
      return doc;
    });
    jest.spyOn(model, 'insertMany').mockImplementation(async (values) => {
      const docs = await Promise.all(values.map(async (value) => {
        const doc = new model(value);
        await doc.validate();
        return doc;
      }));
      rows(model).push(...docs);
      return docs;
    });
    jest.spyOn(model.prototype, 'save').mockImplementation(async function () {
      await this.validate();
      return this;
    });
  }
  await seed();
});

afterAll(() => jest.restoreAllMocks());

it('creates valid demo accounts, graded history, current enrollments and standard schedules', () => {
  expect(students()).toHaveLength(15);
  expect(students().filter((student) => student.role === 'Advising Student')).toHaveLength(9);
  expect(students().filter((student) => student.role === 'Normal Student')).toHaveLength(6);
  // Reqs 36, 37 - every normal-student cohort has two students in different groups with the same subjects.
  for (const [first, partner] of [['64-30001', '64-30003'], ['64-30002', '64-30004'], ['64-20004', '64-30005']]) {
    const [a, b] = [first, partner].map((studentId) => students().find((student) => student.studentId === studentId));
    expect(byId(Group, a.standardScheduleGroup).groupNumber).toBe(1);
    expect(byId(Group, b.standardScheduleGroup).groupNumber).toBe(2);
    expect(currentOf(b).map((row) => courseOf(row).code).sort()).toEqual(currentOf(a).map((row) => courseOf(row).code).sort());
    expect(currentOf(b).every((row) => String(row.standardScheduleGroup) === String(b.standardScheduleGroup))).toBe(true);
  }
  for (const student of students()) {
    expect(resultsOf(student).length).toBeGreaterThan(0);
    expect(currentOf(student).length).toBeGreaterThan(0);
    if (student.role === 'Normal Student') {
      expect(student.scheduleStatus).toBe('Processed');
      expect(byId(Group, student.standardScheduleGroup).published).toBe(true);
    }
  }
  for (const student of students().filter((item) => item.studentId.startsWith('64-200'))) {
    expect(byId(User, student.advisor)?.role).toBe('Advisor');
  }
  for (const student of students().filter((item) => item.studentId.startsWith('64-300'))) {
    expect(student.advisor).toBeUndefined();
  }
});

it('derives each stored GPA from recorded grades and course hours, replacing successful retakes', () => {
  for (const student of students()) {
    const results = resultsOf(student);
    const contributing = results.filter((result) => result.grade !== 'F' || !results.some((other) =>
      other.academicResult === 'passed'
      && courseOf(other).code === courseOf(result).code
      && termOf(other).termStart > termOf(result).termStart));
    const hours = contributing.reduce((total, result) => total + courseOf(result).creditHours, 0);
    const weightedTenths = contributing.reduce((total, result) => total
      + Math.round(numericGrade(result.grade) * 10) * courseOf(result).creditHours, 0);
    expect(student.gpa).toBe(Math.round(weightedTenths / hours) / 10);
    // Below 3.7 only a non-probation advising reason (req 59) keeps a student in advising.
    expect(student.role).toBe(student.gpa >= 3.7 || student.advisingReason ? 'Advising Student' : 'Normal Student');
  }
});

it('provides different grade patterns, unresolved failures, an absence and successful retakes', () => {
  const gradePatterns = new Set();
  for (const student of students()) {
    const results = resultsOf(student);
    expect(new Set(results.map((result) => result.grade)).size).toBeGreaterThanOrEqual(3);
    gradePatterns.add(results.map((result) => result.grade).join(','));
    if (student.role === 'Advising Student') {
      expect(results.some((result) => result.grade === 'F' && !results.some((other) =>
        other.academicResult === 'passed' && courseOf(other).code === courseOf(result).code))).toBe(true);
    }
  }
  expect(gradePatterns.size).toBe(15);
  expect(rows(Registration).some((result) => result.academicResult === 'unattended')).toBe(true);
  const ziad = students().find((student) => student.studentId === '64-30002');
  const attempts = resultsOf(ziad).filter((result) => courseOf(result).code === 'EDPT 201');
  expect(attempts.map((result) => result.academicResult)).toEqual(['failed', 'passed']);
});

it('gives fourth-year Mariam three completed years plus her current fourth year', () => {
  const mariam = students().find((student) => student.studentId === '64-20004');
  const completedYears = [...new Set(resultsOf(mariam).map((result) => termOf(result).academicYear))].sort();
  expect(completedYears).toEqual(['2023/2024', '2024/2025', '2025/2026']);
  expect(currentOf(mariam).every((result) => termOf(result).academicYear === '2026/2027')).toBe(true);
  for (const student of students()) {
    const attendedYears = new Set([...resultsOf(student), ...currentOf(student)]
      .map((result) => termOf(result).academicYear));
    expect(attendedYears.size).toBe(Math.ceil(student.currentSemester / 2));
  }
});

it('keeps final grades before the active term and current courses ungraded', () => {
  const activeStart = new Date('2026-09-01T00:00:00Z');
  for (const student of students()) {
    for (const result of resultsOf(student)) {
      expect(termOf(result).termEnd < activeStart).toBe(true);
      expect(numericGrade(result.grade) < 5).toBe(result.academicResult === 'passed');
    }
    for (const result of currentOf(student)) {
      expect(result.grade).toBeUndefined();
      expect(termOf(result).academicYear).toBe('2026/2027');
    }
  }
});

it('records all earlier required courses and passes prerequisites before dependent enrollments', () => {
  for (const student of students()) {
    const records = [...resultsOf(student), ...currentOf(student)];
    const earlierCourses = rows(Course).filter((course) => course.type !== 'elective'
      && course.majors.includes(student.major)
      && (course.recommendedSemesterByMajor?.[student.major] ?? course.recommendedSemester) < student.currentSemester);
    for (const course of earlierCourses) {
      expect(resultsOf(student).some((result) => courseOf(result).code === course.code)).toBe(true);
    }
    for (const record of records) {
      for (const prerequisite of courseOf(record).prerequisites) {
        expect(resultsOf(student).some((result) => result.academicResult === 'passed'
          && courseOf(result).code === prerequisite
          && termOf(result).termEnd < termOf(record).termStart)).toBe(true);
      }
    }
    if (student.currentSemester > 8) {
      expect(resultsOf(student).some((result) => courseOf(result).code === 'BACH 800')).toBe(true);
    }
  }
});

it('avoids duplicate terms, offerings and registrations and keeps slot counts consistent', () => {
  for (const [model, key] of [
    [Term, (row) => `${row.academicYear}:${row.name}`],
    [Offering, (row) => `${row.course}:${row.term}`],
    [Registration, (row) => `${row.student}:${row.offering}`],
  ]) {
    expect(new Set(rows(model).map(key)).size).toBe(rows(model).length);
  }
  for (const offering of rows(Offering)) {
    for (const slot of offering.slots) {
      const count = rows(Registration).filter((row) => String(row.offering) === String(offering._id)
        && row.assignedSlots.some((id) => String(id) === String(slot._id))).length;
      expect(slot.assignedCount).toBe(count);
    }
  }
});

it('preserves the hardcoded wallet balance', () => {
  expect(students().find((student) => student.studentId === '64-20007').walletBalance).toBe(2200);
});

it('seeds eligible swap groups for Rana, consecutive probation & pending slot request for Omar/Laila, and wallet transactions for Karim', () => {
  // 1. Eligible schedule swaps for Rana Khaled
  const rana = students().find((s) => s.email === 'rana.khaled@student.guc.edu.eg');
  const ranaEligibleSwapGroups = rows(Group).filter((g) =>
    g.major === rana.major
    && g.semester === rana.currentSemester
    && g.published === true
    && String(g._id) !== String(rana.standardScheduleGroup));
  expect(ranaEligibleSwapGroups.length).toBeGreaterThanOrEqual(2);

  // 2. Consecutive probation records for Omar Hassan
  const omar = students().find((s) => s.email === 'omar.hassan@student.guc.edu.eg');
  expect(omar.consecutiveProbationSemesters).toBeGreaterThanOrEqual(2);
  expect(omar.probationWarningLastSentCycle).toBeNull();

  // 3. Dr. Laila Mansour linked to Omar Hassan + pending SlotChangeRequest + unread notification
  const laila = rows(User).find((u) => u.email === 'laila.mansour@guc.edu.eg');
  expect(String(omar.advisor)).toBe(String(laila._id));
  const omarSlotRequests = rows(SlotChangeRequest).filter((r) => String(r.student) === String(omar._id));
  expect(omarSlotRequests).toHaveLength(1);
  expect(omarSlotRequests[0].status).toBe('Pending');
  expect(String(omarSlotRequests[0].advisor)).toBe(String(laila._id));
  const lailaUnreadSlotNotifs = rows(Notification).filter((n) =>
    String(n.user) === String(laila._id) && !n.read && n.category === 'slot_change_submitted');
  expect(lailaUnreadSlotNotifs.length).toBeGreaterThanOrEqual(1);

  // 4. Wallet transactions for Karim Mostafa
  const karim = students().find((s) => s.email === 'karim.mostafa@student.guc.edu.eg');
  const karimTxs = rows(WalletTransaction).filter((tx) => String(tx.student) === String(karim._id));
  expect(karimTxs.map((tx) => tx.type)).toEqual(expect.arrayContaining(['refund', 'payment', 'deferred_charge']));
});
