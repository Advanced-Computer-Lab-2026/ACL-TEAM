jest.mock('../src/models/User', () => ({ find: jest.fn() }));
jest.mock('../src/models/AdvisingScheduleDraft', () => ({ find: jest.fn() }));
jest.mock('../src/models/WorkflowAction', () => ({ find: jest.fn() }));
jest.mock('../src/models/SlotChangeRequest', () => ({ find: jest.fn() }));
jest.mock('../src/models/MandatoryCourseRemovalRequest', () => ({ find: jest.fn() }));
jest.mock('../src/models/ExitExamRequest', () => ({ find: jest.fn() }));
jest.mock('../src/models/GraduationPlan', () => ({ find: jest.fn() }));
jest.mock('../src/models/CourseRegistration', () => ({ find: jest.fn() }));
jest.mock('../src/models/ScheduleSwapRequest', () => ({ find: jest.fn() }));
jest.mock('../src/models/ExtraHoursRequest', () => ({ find: jest.fn() }));
jest.mock('../src/models/Term', () => ({ find: jest.fn() }));

const User = require('../src/models/User');
const Draft = require('../src/models/AdvisingScheduleDraft');
const Action = require('../src/models/WorkflowAction');
const Slot = require('../src/models/SlotChangeRequest');
const Removal = require('../src/models/MandatoryCourseRemovalRequest');
const ExitExamRequest = require('../src/models/ExitExamRequest');
const GraduationPlan = require('../src/models/GraduationPlan');
const Registration = require('../src/models/CourseRegistration');
const Swap = require('../src/models/ScheduleSwapRequest');
const ExtraHours = require('../src/models/ExtraHoursRequest');
const Term = require('../src/models/Term');
const { getPendingWork } = require('../src/services/pendingWorkService');

function query(value) {
  const chain = {
    select: () => chain,
    populate: () => chain,
    sort: () => chain,
    lean: () => Promise.resolve(value),
  };
  return chain;
}

test('exposes exit-exam requests in Coordinator pending work and counts pending decisions', async () => {
  const student = {
    _id: 'student-1',
    role: 'Advising Student',
    fullName: 'Ada Student',
    studentId: '70-00001',
    email: 'ada@example.com',
    advisor: { _id: 'advisor-1', fullName: 'Alex Advisor' },
  };
  const exitExamRequest = {
    _id: 'request-1',
    student,
    advisor: student.advisor,
    courseCode: 'CSEN 201',
    reason: 'No valid placement remains in the generated terms.',
    status: 'Pending',
    responseNote: '',
  };
  User.find.mockReturnValue(query([student]));
  Term.find.mockReturnValue(query([]));
  Draft.find.mockReturnValue(query([]));
  Action.find.mockReturnValue(query([]));
  Slot.find.mockReturnValue(query([]));
  Removal.find.mockReturnValue(query([]));
  ExitExamRequest.find.mockReturnValue(query([exitExamRequest]));
  GraduationPlan.find.mockReturnValue(query([{
    _id: 'plan-1',
    student,
    advisor: student.advisor,
    status: 'Submitted',
    terms: [{ name: 'Spring', academicYear: '2027/2028', courses: [{ code: 'CSEN 101' }] }],
    totalCreditHours: 3,
    remainingCourseCount: 1,
    submittedAt: new Date('2026-11-14T12:00:00.000Z'),
  }]));
  Registration.find.mockReturnValue(query([]));
  Swap.find.mockReturnValue(query([]));
  ExtraHours.find.mockReturnValue(query([]));

  const data = await getPendingWork();

  expect(data.exitExamRequests).toEqual([exitExamRequest]);
  expect(data.graduationPlanRequests).toHaveLength(1);
  expect(data.graduationPlanRequests[0].status).toBe('Submitted');
  expect(GraduationPlan.find).toHaveBeenCalledWith({
    student: { $in: [student._id] },
    status: 'Submitted',
  });
  expect(data.requestTypes.exit_exam).toBe('Exit-exam request');
  expect(data.requestTypes.graduation_plan).toBe('Graduation-plan review');
  expect(data.summary.pendingRequests).toBeGreaterThan(0);
  expect(data.students[0].requests).toContainEqual(expect.objectContaining({
    type: 'exit_exam',
    status: 'Pending',
    pending: true,
    description: 'CSEN 201 · No valid placement remains in the generated terms.',
  }));
  expect(data.students[0].requests).toContainEqual(expect.objectContaining({
    type: 'graduation_plan',
    status: 'Submitted',
    pending: true,
    description: 'Graduation plan is awaiting Coordinator review',
  }));
});
