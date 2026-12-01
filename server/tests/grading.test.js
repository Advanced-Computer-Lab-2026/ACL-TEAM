const mongoose = require('mongoose');
const User = require('../src/models/User');
const Registration = require('../src/models/CourseRegistration');
const { GRADE_POINTS, numericGrade, classifyGpa } = require('../src/constants/grading');

const account = (gpa, role = 'Advising Student') => new User({
  fullName: 'Grading Test', email: 'grading@student.guc.edu.eg', password: 'test-only',
  role, gpa,
});

afterEach(() => jest.restoreAllMocks());

it('implements all twelve grade boundaries supplied by the user', () => {
  expect(GRADE_POINTS).toEqual({
    'A+': 0.7, A: 1, 'A-': 1.3, 'B+': 1.7, B: 2, 'B-': 2.3,
    'C+': 2.7, C: 3, 'C-': 3.3, 'D+': 3.7, D: 4, F: 5,
  });
  expect(numericGrade(' a+ ')).toBe(0.7);
  expect(numericGrade('5.0')).toBe(5);
  expect(numericGrade('E')).toBeNull();
  expect(numericGrade('')).toBeNull();
});

it.each([
  [0.7, 'Normal Student', 'Good Academic Standing'],
  [1.8, 'Normal Student', 'Good Academic Standing'],
  [3.499, 'Normal Student', 'Good Academic Standing'],
  [3.5, 'Normal Student', 'Good Academic Standing'],
  [3.699, 'Normal Student', 'Good Academic Standing'],
  [3.7, 'Advising Student', 'Probation'],
  [5, 'Advising Student', 'Probation'],
])('classifies GPA %s without changing its numeric value', async (gpa, role, academicStanding) => {
  const user = account(gpa);
  await user.validate();
  expect(user).toMatchObject({ gpa, role, academicStanding });
});

it.each([0, 0.69, 5.01, -1, Infinity])('rejects an out-of-range GPA of %s', async (gpa) => {
  await expect(account(gpa).validate()).rejects.toThrow();
  expect(() => classifyGpa(gpa)).toThrow();
});

it('leaves staff and students without a GPA in their existing roles', async () => {
  const staff = account(3.7, 'Advisor');
  const student = account(undefined);
  await staff.validate();
  await student.validate();
  expect(staff.role).toBe('Advisor');
  expect(student.role).toBe('Advising Student');
});

it('applies classification and revokes stale roles on query GPA updates', async () => {
  const lookup = { select: () => lookup, session: () => lookup, lean: async () => ({ role: 'Advising Student', gpa: 4 }) };
  jest.spyOn(User, 'findOne').mockReturnValue(lookup);
  const write = jest.spyOn(User.collection, 'updateOne').mockResolvedValue({ matchedCount: 1, modifiedCount: 1 });
  await User.updateOne({ _id: new mongoose.Types.ObjectId() }, { $set: { gpa: 1.8 } });
  expect(write.mock.calls[0][1]).toMatchObject({
    $set: { gpa: 1.8, role: 'Normal Student', academicStanding: 'Good Academic Standing' },
    $inc: { tokenVersion: 1 },
  });
});

it('rejects unclassified arithmetic and bulk GPA updates', async () => {
  await expect(User.updateOne({}, { $inc: { gpa: 0.1 } })).rejects.toThrow('Set GPA explicitly');
  await expect(User.updateMany({}, { $set: { gpa: 4 } })).rejects.toThrow('individually');
});

it('does not use an insert-only GPA to reclassify an existing student', async () => {
  const lookup = { select: () => lookup, session: () => lookup, lean: async () => ({ role: 'Normal Student', gpa: 1.8 }) };
  jest.spyOn(User, 'findOne').mockReturnValue(lookup);
  const write = jest.spyOn(User.collection, 'updateOne').mockResolvedValue({ matchedCount: 1, modifiedCount: 1 });
  await User.updateOne({ _id: new mongoose.Types.ObjectId() }, { $setOnInsert: { gpa: 4 }, $set: { isActive: true } }, { upsert: true });
  expect(write.mock.calls[0][1].$set.role).toBe('Normal Student');
});

it('validates transcript grades against the new scale', async () => {
  const ids = { student: new mongoose.Types.ObjectId(), offering: new mongoose.Types.ObjectId(), term: new mongoose.Types.ObjectId() };
  await expect(new Registration({ ...ids, grade: 'A+', academicResult: 'passed' }).validate()).resolves.toBeUndefined();
  await expect(new Registration({ ...ids, grade: 'E' }).validate()).rejects.toThrow();
});

it('seeds roles and standing consistently with the German GPA threshold', () => {
  const { advisingStudents, normalStudents } = require('../src/data/users');
  for (const student of [...advisingStudents, ...normalStudents]) {
    expect(student).toMatchObject(classifyGpa(student.gpa, student.advisingReason));
  }
  expect(normalStudents.find((s) => s.studentId === '64-20004').role).toBe('Normal Student');
  expect(normalStudents.some((s) => s.studentId === '64-30001')).toBe(true);
  expect(normalStudents.some((s) => s.studentId === '64-30002')).toBe(true);
  expect(normalStudents.every((s) => s.gpa < 3.7)).toBe(true);
  expect(advisingStudents.every((s) => s.gpa >= 3.7 || s.advisingReason)).toBe(true);
  const belowProbation = advisingStudents.filter((s) => s.gpa < 3.7);
  expect(belowProbation).toHaveLength(20);
  expect(belowProbation.every((s) => s.academicStanding === 'Good Academic Standing')).toBe(true);
});

it('keeps a student below 3.7 in advising with good standing for a non-probation reason (req 59)', () => {
  expect(classifyGpa(2.8, 'Unattended courses')).toEqual({ role: 'Advising Student', academicStanding: 'Good Academic Standing' });
  expect(classifyGpa(2.8, 'Transfer from another major/university').role).toBe('Advising Student');
  expect(classifyGpa(2.8, 'Probation').role).toBe('Normal Student');
  expect(classifyGpa(2.8).role).toBe('Normal Student');
  expect(classifyGpa(3.9, 'Unattended courses')).toEqual({ role: 'Advising Student', academicStanding: 'Probation' });
});
