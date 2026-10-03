const User = require('../models/User');

// Req 15 - an Advising Student sees the name and GUC email of their assigned advisor.
// The student is always taken from the login token, never from the URL, so nobody can look
// at another student's advisor.

// GET /api/my-advisor
exports.getMyAdvisor = async (req, res) => {
  try {
    const student = await User.findById(req.user._id).populate('advisor', 'fullName email');
    const advisor = student && student.advisor;
    res.json({
      advisor: advisor ? { fullName: advisor.fullName, email: advisor.email } : null,
    });
  } catch (err) {
    console.error('Could not load the assigned advisor:', err.message);
    res.status(500).json({ message: 'Could not load your advisor' });
  }
};