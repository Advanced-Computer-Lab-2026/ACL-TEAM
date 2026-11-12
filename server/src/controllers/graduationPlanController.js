const mongoose = require('mongoose');
const User = require('../models/User');
const Course = require('../models/Course');
const Term = require('../models/Term');
const AdvisingScheduleDraft = require('../models/AdvisingScheduleDraft');
const ExitExamDecision = require('../models/ExitExamDecision');
const GraduationPlan = require('../models/GraduationPlan');
const ROLES = require('../constants/roles');
const { calculateCreditHourAllowances } = require('../utils/advisingStudentSummary');
const { loadHistory } = require('./historyController');
const { buildGraduationPlan, GraduationPlanError, futureTerms } = require('../services/graduationPlanService');
const { notifyGraduationOrExitExamDecision } = require('../services/notificationService');

const STUDENT_ROLES = [ROLES.ADVISING_STUDENT];
const STUDENT_FIELDS = '_id studentId fullName email role faculty major gpa academicStanding currentSemester advisor';

async function assignedStudents(advisorId) {
  return User.find({ advisor: advisorId, role: { $in: STUDENT_ROLES } })
    .select(STUDENT_FIELDS)
    .sort({ fullName: 1, studentId: 1 })
    .lean();
}

async function studentPlanData(student) {
  const [history, savedPlan, exitExamDecision] = await Promise.all([
    loadHistory(student),
    GraduationPlan.findOne({ student: student._id, advisor: student.advisor }).lean()
      .then((plan) => ({ plan, readError: null }))
      .catch((error) => {
        console.error(`Could not read saved graduation plan for ${student.studentId}:`, error.message);
        return { plan: null, readError: error.message };
      }),
    ExitExamDecision.findOne({ student: student._id }).select('courseCode decision note decidedAt').lean(),
  ]);
  return {
    student: {
      id: student._id,
      studentId: student.studentId,
      fullName: student.fullName,
      email: student.email,
      role: student.role,
    },
    plan: savedPlan.plan,
    planReadError: savedPlan.readError,
    failedCourses: history.failedCourses,
    exitExamDecision,
  };
}

exports.listMine = async (req, res) => {
  try {
    const students = await assignedStudents(req.user._id);
    const results = await Promise.all(students.map(studentPlanData));
    return res.json({ students: results });
  } catch (err) {
    console.error('Could not load assigned graduation plans:', err.message);
    return res.status(500).json({ message: 'Could not load graduation plans' });
  }
};

async function generateForStudent(student, advisorId, calendarTerms, now) {
  const [history, courses, draft] = await Promise.all([
    loadHistory(student),
    Course.find({ faculty: student.faculty, majors: student.major })
      .select('code name type creditHours prerequisites offeringSeason')
      .lean(),
    AdvisingScheduleDraft.findOne({ student: student._id }).select('term approvedExtraHours').lean(),
  ]);
  const { standardAllowance, allowance } = calculateCreditHourAllowances(student);
  const baseLimit = allowance ?? standardAllowance;
  const onProbation = standardAllowance != null && allowance != null && allowance < standardAllowance;
  const terms = futureTerms(calendarTerms, now).map((term) => {
    const draftTermMatches = Boolean(draft?.term) && String(draft.term) === String(term._id || '');
    const approvedExtraHours = !onProbation && draftTermMatches
      ? Number(draft?.approvedExtraHours || 0)
      : 0;
    return { ...term, approvedExtraHours };
  });
  const planData = buildGraduationPlan({
    remainingCourses: history.remainingCourses,
    catalogCourses: courses,
    completedCodes: history.completedCourses.map((course) => course.code),
    currentCodes: history.currentCourses.map((course) => course.code),
    exitExamSubstitution: history.exitExamSubstitution,
    terms,
    baseCreditHourLimit: baseLimit,
  });
  try {
    const savedPlan = await GraduationPlan.findOneAndUpdate(
      { student: student._id },
      {
        $set: {
          advisor: advisorId,
          ...planData,
          generatedAt: now,
        },
      },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    ).lean();
    return { plan: savedPlan, saved: true };
  } catch (error) {
    console.error(`Could not save graduation plan for ${student.studentId}:`, error.message);
    return {
      plan: { ...planData, student: student._id, advisor: advisorId, generatedAt: now },
      saved: false,
      persistenceError: error.message,
    };
  }
}

exports.generateMine = async (req, res) => {
  try {
    const now = new Date();
    const [students, calendarTerms] = await Promise.all([
      assignedStudents(req.user._id),
      Term.find().select('name academicYear termStart termEnd').lean(),
    ]);
    const results = [];
    for (const student of students) {
      try {
        const generated = await generateForStudent(student, req.user._id, calendarTerms, now);
        results.push({
          student: { id: student._id, studentId: student.studentId, fullName: student.fullName },
          status: generated.saved ? 'planned' : 'unsaved',
          plan: generated.plan,
          ...(generated.saved ? {} : {
            message: `Plan computed but not saved: ${generated.persistenceError}`,
          }),
        });
      } catch (err) {
        if (!(err instanceof GraduationPlanError)) {
          console.error(`Could not generate graduation plan for ${student.studentId}:`, err.message);
        }
        results.push({
          student: { id: student._id, studentId: student.studentId, fullName: student.fullName },
          status: 'blocked',
          message: err.message || 'Could not generate this graduation plan.',
          blockers: err.blockers || [],
        });
      }
    }
    return res.json({ results });
  } catch (err) {
    console.error('Could not generate assigned graduation plans:', err.message);
    return res.status(500).json({ message: 'Could not generate graduation plans' });
  }
};

exports.generateOne = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.studentId)) {
      return res.status(404).json({ message: 'Assigned student not found' });
    }
    const student = await User.findOne({
      _id: req.params.studentId,
      advisor: req.user._id,
      role: { $in: STUDENT_ROLES },
    }).select(STUDENT_FIELDS).lean();
    if (!student) return res.status(404).json({ message: 'Assigned student not found' });
    const calendarTerms = await Term.find().select('name academicYear termStart termEnd').lean();
    const generated = await generateForStudent(student, req.user._id, calendarTerms, new Date());
    return res.json({
      plan: generated.plan,
      saved: generated.saved,
      ...(generated.saved ? {} : { message: `Plan computed but not saved: ${generated.persistenceError}` }),
    });
  } catch (err) {
    if (err instanceof GraduationPlanError) {
      return res.status(409).json({ message: err.message, blockers: err.blockers });
    }
    console.error('Could not generate graduation plan:', err.message);
    return res.status(500).json({ message: 'Could not generate graduation plan' });
  }
};

exports.recordExitExamDecision = async (req, res) => {
  try {
    if (!mongoose.Types.ObjectId.isValid(req.params.studentId)) {
      return res.status(404).json({ message: 'Assigned advising student not found' });
    }
    const student = await User.findOne({
      _id: req.params.studentId,
      advisor: req.user._id,
      role: ROLES.ADVISING_STUDENT,
    }).select(STUDENT_FIELDS).lean();
    if (!student) return res.status(404).json({ message: 'Assigned advising student not found' });

    const courseCode = String(req.body?.courseCode || '').trim();
    const decision = String(req.body?.decision || '').trim();
    const note = String(req.body?.note || '').trim();
    if (!courseCode || !['Passed', 'Failed'].includes(decision)) {
      return res.status(400).json({ message: 'Choose a failed course and record Passed or Failed for its exit exam.' });
    }

    const history = await loadHistory(student);
    if (!history.failedCourses.some((course) => course.code === courseCode)) {
      return res.status(400).json({ message: 'An exit exam can only cover one unresolved failed course.' });
    }
    const existing = await ExitExamDecision.findOne({ student: student._id }).lean();
    if (existing && existing.courseCode !== courseCode) {
      return res.status(409).json({ message: `The recorded exit exam covers ${existing.courseCode}; only one failed course can be covered.` });
    }
    const examDecision = await ExitExamDecision.findOneAndUpdate(
      { student: student._id },
      {
        $set: {
          courseCode,
          decision,
          decidedBy: req.user._id,
          note,
          decidedAt: new Date(),
        },
      },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    ).lean();
    await notifyGraduationOrExitExamDecision(student, {
      decisionType: 'exit_exam',
      decision,
      note: [courseCode, note].filter(Boolean).join(' — '),
      recordStudentId: student._id,
    });
    return res.json({
      message: `Exit-exam decision for ${courseCode} recorded and student notified.`,
      exitExamDecision: examDecision,
    });
  } catch (err) {
    console.error('Could not record exit-exam decision:', err.message);
    return res.status(500).json({ message: 'Could not record exit-exam decision' });
  }
};
