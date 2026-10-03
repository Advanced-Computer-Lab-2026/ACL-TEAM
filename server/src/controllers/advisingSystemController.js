const User = require('../models/User');
const AdvisingSystemAdvisor = require('../models/AdvisingSystemAdvisor');
const ROLES = require('../constants/roles');

// Req 11, 12 - Coordinator adds or removes advisors from the advising system by GUC email.
// Advisor accounts already exist (there is no sign-up), so adding only records that the
// advisor is part of the advising system. Removing flips that record off: the User, their
// assigned students and their previous actions in the schedule activity history are kept.

const ADVISOR_EMAIL = /^[^\s@]+@guc\.edu\.eg$/;

const normalizeEmail = (value) => (typeof value === 'string' ? value.trim().toLowerCase() : '');

const emailProblem = (email) => {
  if (!email) return "Enter the advisor's GUC email";
  if (!ADVISOR_EMAIL.test(email)) return 'Advisor emails end in @guc.edu.eg';
  return null;
};

const findAdvisor = (email) => User.findOne({ email, role: ROLES.ADVISOR });

const toAdvisor = (user, membership) => ({
  id: user._id,
  fullName: user.fullName,
  email: user.email,
  isActive: user.isActive,
  inAdvisingSystem: Boolean(membership && membership.inAdvisingSystem),
  addedAt: membership ? membership.addedAt : undefined,
  removedAt: membership ? membership.removedAt : undefined,
});

const noAdvisor = (res) => res.status(404).json({ message: 'No advisor account uses that GUC email' });

// GET /api/advisors - advisors currently in the advising system
exports.listAdvisors = async (req, res) => {
  try {
    const memberships = await AdvisingSystemAdvisor.find({ inAdvisingSystem: true })
      .populate('advisor', 'fullName email isActive')
      .lean();

    const advisors = memberships
      .filter((m) => m.advisor)
      .map((m) => toAdvisor(m.advisor, m))
      .sort((a, b) => a.fullName.localeCompare(b.fullName));
    res.json(advisors);
  } catch (err) {
    console.error('Could not load advising-system advisors:', err.message);
    res.status(500).json({ message: 'Could not load the advisors' });
  }
};

// GET /api/advisors/lookup/:email - shows the advisor's full name once a valid email is entered
exports.lookupAdvisor = async (req, res) => {
  const email = normalizeEmail(req.params.email);
  const problem = emailProblem(email);
  if (problem) return res.status(400).json({ message: problem });

  try {
    const advisor = await findAdvisor(email);
    if (!advisor) return noAdvisor(res);
    const membership = await AdvisingSystemAdvisor.findOne({ advisor: advisor._id });
    res.json(toAdvisor(advisor, membership));
  } catch (err) {
    console.error('Advisor lookup failed:', err.message);
    res.status(500).json({ message: 'Could not look up the advisor' });
  }
};

// POST /api/advisors  body: { email }
exports.addAdvisor = async (req, res) => {
  const email = normalizeEmail(req.body.email);
  const problem = emailProblem(email);
  if (problem) return res.status(400).json({ message: problem });

  try {
    const advisor = await findAdvisor(email);
    if (!advisor) return noAdvisor(res);
    if (!advisor.isActive) {
      return res.status(400).json({
        message: `${advisor.fullName}'s account is deactivated. An Administrator must activate it first.`,
      });
    }

    const alreadyIn = () =>
      res.status(409).json({ message: `${advisor.fullName} is already in the advising system` });

    const existing = await AdvisingSystemAdvisor.findOne({ advisor: advisor._id });
    if (existing && existing.inAdvisingSystem) return alreadyIn();

    // The filter only matches while the advisor is out of the system, so two coordinators
    // adding at once cannot both succeed (the second hits the unique advisor index).
    const addedAt = new Date();
    try {
      await AdvisingSystemAdvisor.updateOne(
        { advisor: advisor._id, inAdvisingSystem: { $ne: true } },
        { $set: { inAdvisingSystem: true, addedBy: req.user._id, addedAt } },
        { upsert: true }
      );
    } catch (err) {
      if (err.code === 11000) return alreadyIn();
      throw err;
    }

    res.status(201).json({
      message: `${advisor.fullName} was added to the advising system`,
      advisor: toAdvisor(advisor, { inAdvisingSystem: true, addedAt }),
    });
  } catch (err) {
    console.error('Adding an advisor failed:', err.message);
    res.status(500).json({ message: 'Could not add the advisor' });
  }
};

// DELETE /api/advisors/:email
exports.removeAdvisor = async (req, res) => {
  const email = normalizeEmail(req.params.email);
  const problem = emailProblem(email);
  if (problem) return res.status(400).json({ message: problem });

  try {
    const advisor = await findAdvisor(email);
    if (!advisor) return noAdvisor(res);

    // Only the membership flag changes; nothing the advisor did before is deleted.
    const removedAt = new Date();
    const result = await AdvisingSystemAdvisor.updateOne(
      { advisor: advisor._id, inAdvisingSystem: true },
      { $set: { inAdvisingSystem: false, removedBy: req.user._id, removedAt } }
    );
    if (result.modifiedCount !== 1) {
      return res.status(409).json({ message: `${advisor.fullName} is not in the advising system` });
    }

    res.json({
      message: `${advisor.fullName} was removed from the advising system. Their previous actions are kept in the schedule activity history.`,
      advisor: toAdvisor(advisor, { inAdvisingSystem: false, removedAt }),
    });
  } catch (err) {
    console.error('Removing an advisor failed:', err.message);
    res.status(500).json({ message: 'Could not remove the advisor' });
  }
};
