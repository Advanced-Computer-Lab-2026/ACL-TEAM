const User = require('../models/User');
const AdvisingSystemAdvisor = require('../models/AdvisingSystemAdvisor');
const ROLES = require('../constants/roles');
const notify = require('../utils/notify');

// Req 14 - Coordinator assigns or reassigns an advisor to an advising student.
// Only the student's `advisor` reference changes. Schedule, requests and plans are untouched,
// and every change is appended to advisorHistory so earlier advisors are never lost.

const OBJECT_ID = /^[a-f0-9]{24}$/i;

const normalizeEmail = (v) => (typeof v === 'string' ? v.trim().toLowerCase() : '');

// A student can be found by database id, student ID (64-20001) or GUC email.
const findStudentDoc = (key) => {
  if (OBJECT_ID.test(key)) return User.findById(key);
  if (key.includes('@')) return User.findOne({ email: key.toLowerCase() });
  return User.findOne({ studentId: key });
};

const loadStudent = async (key) => {
  const student = await findStudentDoc(String(key).trim())
    .populate('advisor', 'fullName email')
    .populate('advisorHistory.from advisorHistory.to advisorHistory.changedBy', 'fullName');
  return student && student.role === ROLES.ADVISING_STUDENT ? student : null;
};

const nameOf = (u) => (u ? u.fullName : null);

const toStudent = (s) => ({
  id: s._id,
  studentId: s.studentId,
  fullName: s.fullName,
  email: s.email,
  advisor: s.advisor ? { id: s.advisor._id, fullName: s.advisor.fullName, email: s.advisor.email } : null,
  history: (s.advisorHistory || [])
    .map((h) => ({ from: nameOf(h.from), to: nameOf(h.to), changedBy: nameOf(h.changedBy), changedAt: h.changedAt }))
    .reverse(), // newest first
});

const noStudent = (res) => res.status(404).json({ message: 'No advising student matches that ID or email' });

// GET /api/advisor-assignments/:student - current advisor and advisor history
exports.getAssignment = async (req, res) => {
  try {
    const student = await loadStudent(req.params.student);
    if (!student) return noStudent(res);
    res.json(toStudent(student));
  } catch (err) {
    console.error('Could not load the advisor assignment:', err.message);
    res.status(500).json({ message: 'Could not load the student' });
  }
};

// PATCH /api/advisor-assignments/:student  body: { advisorEmail }
exports.assignAdvisor = async (req, res) => {
  const email = normalizeEmail(req.body && req.body.advisorEmail);
  if (!email) return res.status(400).json({ message: "Enter the advisor's GUC email" });

  try {
    const student = await loadStudent(req.params.student);
    if (!student) return noStudent(res);

    const advisor = await User.findOne({ email, role: ROLES.ADVISOR });
    if (!advisor) return res.status(404).json({ message: 'No advisor account uses that GUC email' });
    if (!advisor.isActive) {
      return res.status(400).json({ message: `${advisor.fullName}'s account is deactivated` });
    }
    const membership = await AdvisingSystemAdvisor.findOne({ advisor: advisor._id, inAdvisingSystem: true });
    if (!membership) {
      return res.status(400).json({ message: `${advisor.fullName} is not in the advising system` });
    }

    const previous = student.advisor ? student.advisor._id : null;
    if (previous && String(previous) === String(advisor._id)) {
      return res.status(409).json({ message: `${advisor.fullName} is already this student's advisor` });
    }

    // Matches only while the advisor is still the one we just read, so two coordinators cannot collide.
    const result = await User.updateOne(
      { _id: student._id, advisor: previous },
      {
        $set: { advisor: advisor._id },
        $push: { advisorHistory: { from: previous, to: advisor._id, changedBy: req.user._id, changedAt: new Date() } },
      }
    );
    if (result.modifiedCount !== 1) {
      return res.status(409).json({ message: 'This student was changed by someone else. Look the student up again.' });
    }

    const label = `${student.fullName} (${student.studentId})`;
    await notify([
      {
        user: student._id,
        message: previous
          ? `Your advisor was changed from ${student.advisor.fullName} to ${advisor.fullName} (${advisor.email}).`
          : `${advisor.fullName} (${advisor.email}) is now your advisor.`,
      },
      { user: advisor._id, message: `${label} was assigned to you as an advising student.`, type: 'success' },
      previous && { user: previous, message: `${label} was reassigned from you to ${advisor.fullName}.`, type: 'warning' },
    ]);

    const updated = await loadStudent(student._id);
    res.json({
      message: previous
        ? `${student.fullName}'s advisor changed from ${student.advisor.fullName} to ${advisor.fullName}.`
        : `${advisor.fullName} is now the advisor of ${student.fullName}.`,
      student: toStudent(updated),
    });
  } catch (err) {
    console.error('Assigning an advisor failed:', err.message);
    res.status(500).json({ message: 'Could not assign the advisor' });
  }
};