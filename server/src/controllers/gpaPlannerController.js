const mongoose = require('mongoose');
const User = require('../models/User');
const CourseRegistration = require('../models/CourseRegistration');
const GpaPlan = require('../models/GpaPlan');
const ROLES = require('../constants/roles');
const { isStudentRole, ADVISING_GPA } = require('../constants/grading');
const { projectGpa, plannableRegistrations, nearLine, isLetterGrade, GRADES } = require('../utils/gpaProjection');

// Probation early-warning and recovery planner.
// Students: enter expected grades and see the projected GPA against the 3.7 probation line.
// Advisors and Coordinators: a watchlist of students whose GPA is close to the line.

const MAX_GRADES = 60;
const NEAR_BAND = 0.5;

const loadRegistrations = (studentId) => CourseRegistration.find({ student: studentId })
  .populate({ path: 'offering', select: 'course', populate: { path: 'course', select: 'code name creditHours' } })
  .populate('term', 'name academicYear termStart termEnd')
  .lean();

// Accepts [{ registrationId, grade }]; an empty grade clears that course. Returns { grades } or { error }.
function readGrades(body, registrations) {
  const input = body?.grades;
  if (!Array.isArray(input)) return { error: 'Send the expected grades as a list called grades' };
  if (input.length > MAX_GRADES) return { error: `At most ${MAX_GRADES} expected grades can be sent` };
  const plannable = new Map(plannableRegistrations(registrations).map((registration) => [String(registration._id), registration]));
  const grades = new Map();
  for (const entry of input) {
    const registrationId = String(entry?.registrationId || '');
    if (!mongoose.isValidObjectId(registrationId) || !plannable.has(registrationId)) {
      return { error: 'An expected grade refers to a course you are not taking now' };
    }
    if (entry.grade == null || entry.grade === '') { grades.delete(registrationId); continue; }
    if (!isLetterGrade(entry.grade)) return { error: `Choose a grade from ${GRADES.join(', ')}` };
    grades.set(registrationId, entry.grade.trim().toUpperCase());
  }
  return { grades: [...grades].map(([registrationId, grade]) => ({ registrationId, grade })), plannable };
}

const fail = (res, err, fallback) => {
  console.error(`${fallback}:`, err.message);
  return res.status(500).json({ message: fallback });
};

const studentFacts = (user) => ({
  id: user._id, studentId: user.studentId, fullName: user.fullName, role: user.role,
  recordedGpa: Number.isFinite(user.gpa) ? user.gpa : null, academicStanding: user.academicStanding || null,
});

// GET /api/gpa-planner/me - the courses being taken now, the saved expected grades and the projection.
exports.getMine = async (req, res) => {
  try {
    if (!isStudentRole(req.user.role)) return res.status(403).json({ message: 'You are not allowed to do this' });
    const [registrations, plan] = await Promise.all([
      loadRegistrations(req.user._id),
      GpaPlan.findOne({ student: req.user._id }).lean(),
    ]);
    const saved = (plan?.grades || []).map((entry) => ({ registrationId: String(entry.registration), grade: entry.grade }));
    return res.json({
      student: studentFacts(req.user),
      grades: GRADES,
      savedAt: plan?.updatedAt || null,
      ...projectGpa(registrations, saved),
    });
  } catch (err) {
    return fail(res, err, 'Could not load the GPA planner');
  }
};

// POST /api/gpa-planner/me/preview  body: { grades: [{ registrationId, grade }] }
// Recalculates the projection as the student changes a grade. Nothing is saved.
exports.previewMine = async (req, res) => {
  try {
    if (!isStudentRole(req.user.role)) return res.status(403).json({ message: 'You are not allowed to do this' });
    const registrations = await loadRegistrations(req.user._id);
    const { grades, error } = readGrades(req.body, registrations);
    if (error) return res.status(400).json({ message: error });
    return res.json(projectGpa(registrations, grades));
  } catch (err) {
    return fail(res, err, 'Could not project the GPA');
  }
};

// PUT /api/gpa-planner/me  body: { grades: [{ registrationId, grade }] }
// Saves the expected grades so the student's Advisor and the Coordinator see the projection.
exports.saveMine = async (req, res) => {
  try {
    if (!isStudentRole(req.user.role)) return res.status(403).json({ message: 'You are not allowed to do this' });
    const registrations = await loadRegistrations(req.user._id);
    const { grades, plannable, error } = readGrades(req.body, registrations);
    if (error) return res.status(400).json({ message: error });
    const projection = projectGpa(registrations, grades);
    const plan = await GpaPlan.findOneAndUpdate(
      { student: req.user._id },
      { $set: {
        grades: grades.map(({ registrationId, grade }) => ({
          registration: registrationId, courseCode: plannable.get(registrationId).offering.course.code, grade,
        })),
        projectedGpa: grades.length ? projection.projected.gpa : null,
        projectedStanding: grades.length ? projection.projected.standing : null,
      } },
      { new: true, upsert: true, runValidators: true, setDefaultsOnInsert: true }
    ).lean();
    return res.json({
      message: grades.length ? 'Expected grades saved. Your advisor can now see this projection.' : 'Expected grades cleared.',
      student: studentFacts(req.user),
      grades: GRADES,
      savedAt: plan?.updatedAt || new Date(),
      ...projection,
    });
  } catch (err) {
    return fail(res, err, 'Could not save the expected grades');
  }
};

// GET /api/gpa-planner/watchlist
// Students whose recorded GPA, or saved projection, is within 0.5 of the 3.7 probation line,
// closest first. An Advisor sees their own assigned students; a Coordinator sees every student.
exports.watchlist = async (req, res) => {
  try {
    const scope = req.user.role === ROLES.ADVISOR
      ? { advisor: req.user._id, role: ROLES.ADVISING_STUDENT }
      : { role: { $in: [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT] } };
    const students = await User.find({ ...scope, isActive: { $ne: false }, gpa: { $ne: null } })
      .select('_id studentId fullName email role major currentSemester gpa academicStanding advisor')
      .populate('advisor', 'fullName email')
      .sort({ fullName: 1 })
      .lean();
    const plans = students.length
      ? await GpaPlan.find({ student: { $in: students.map((student) => student._id) } })
        .select('student projectedGpa projectedStanding grades updatedAt').lean()
      : [];
    const planByStudent = new Map(plans.map((plan) => [String(plan.student), plan]));

    const rows = [];
    for (const student of students) {
      const plan = planByStudent.get(String(student._id));
      const projectedGpa = plan?.grades?.length && Number.isFinite(plan.projectedGpa) ? plan.projectedGpa : null;
      const now = nearLine(student.gpa, NEAR_BAND);
      const later = nearLine(projectedGpa, NEAR_BAND);
      if (!now && !later) continue;
      const onProbation = Number(student.gpa) >= ADVISING_GPA;
      const projectedProbation = projectedGpa == null ? null : projectedGpa >= ADVISING_GPA;
      rows.push({
        _id: student._id,
        studentId: student.studentId,
        fullName: student.fullName,
        email: student.email,
        studentType: student.role,
        major: student.major || null,
        currentSemester: student.currentSemester ?? null,
        advisor: student.advisor ? { fullName: student.advisor.fullName, email: student.advisor.email } : null,
        gpa: Number(student.gpa),
        standing: onProbation ? 'Probation' : 'Good Academic Standing',
        distance: Math.round(Math.abs(Number(student.gpa) - ADVISING_GPA) * 10) / 10,
        status: onProbation ? 'On probation' : 'At risk',
        projectedGpa,
        projectedStanding: projectedGpa == null ? null : projectedProbation ? 'Probation' : 'Good Academic Standing',
        outlook: projectedGpa == null ? 'No projection yet'
          : onProbation && !projectedProbation ? 'Expected to recover'
            : !onProbation && projectedProbation ? 'Expected to enter probation'
              : onProbation ? 'Expected to stay on probation' : 'Expected to stay clear',
        plannedAt: projectedGpa == null ? null : plan.updatedAt || null,
      });
    }
    rows.sort((a, b) => a.distance - b.distance || a.fullName.localeCompare(b.fullName));
    return res.json({
      probationLine: ADVISING_GPA,
      band: NEAR_BAND,
      summary: {
        total: rows.length,
        atRisk: rows.filter((row) => row.status === 'At risk').length,
        onProbation: rows.filter((row) => row.status === 'On probation').length,
        withProjection: rows.filter((row) => row.projectedGpa != null).length,
        expectedToEnter: rows.filter((row) => row.outlook === 'Expected to enter probation').length,
        expectedToRecover: rows.filter((row) => row.outlook === 'Expected to recover').length,
      },
      students: rows,
    });
  } catch (err) {
    return fail(res, err, 'Could not load the probation watchlist');
  }
};
