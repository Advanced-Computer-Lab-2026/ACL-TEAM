const mongoose = require('mongoose');
const User = require('../models/User');
const notify = require('../utils/notify');

// Req 10 - Member 6. Administrators activate or deactivate user accounts.
// Deactivating only flips User.isActive: login and the protect middleware already
// refuse inactive accounts, and no academic, scheduling or audit data is deleted.

// The account can be identified by its database id, student ID (64-20001) or GUC email,
// so links from any page (student details, directory, lookup) work.
const findAccount = (key) => {
  if (mongoose.isValidObjectId(key)) return User.findById(key);
  if (/^\d{2}-\d{4,5}$/.test(key)) return User.findOne({ studentId: key });
  if (key.includes('@')) return User.findOne({ email: key.trim().toLowerCase() });
  return null;
};

const toAccount = (user) => ({
  id: user._id,
  fullName: user.fullName,
  email: user.email,
  role: user.role,
  isActive: user.isActive,
  studentId: user.studentId,
  major: user.major,
  currentSemester: user.currentSemester,
  enrollmentStatus: user.enrollmentStatus,
  updatedAt: user.updatedAt,
});

// GET /api/users/:id/account
exports.getAccount = async (req, res) => {
  try {
    const user = await findAccount(req.params.id);
    if (!user) return res.status(404).json({ message: 'No account matches that ID or email' });
    res.json(toAccount(user));
  } catch (err) {
    res.status(500).json({ message: 'Could not load the account' });
  }
};

// PATCH /api/users/:id/status  body: { isActive: true | false }
exports.setAccountStatus = async (req, res) => {
  try {
    const { isActive } = req.body;
    if (typeof isActive !== 'boolean') {
      return res.status(400).json({ message: 'isActive must be true or false' });
    }

    const user = await findAccount(req.params.id);
    if (!user) return res.status(404).json({ message: 'No account matches that ID or email' });
    if (!isActive && String(user._id) === String(req.user._id)) {
      return res.status(400).json({ message: 'You cannot deactivate your own account' });
    }

    // updateOne changes only this field, so no other user data is touched or re-validated
    await User.updateOne({ _id: user._id }, { $set: { isActive } });
    user.isActive = isActive;
    await notify([{
      user: user._id,
      message: isActive
        ? `Your account was activated by ${req.user.fullName}.`
        : `Your account was deactivated by ${req.user.fullName}. Your academic and scheduling history is kept.`,
      type: isActive ? 'success' : 'warning',
    }]);
    res.json({
      message: `${user.fullName}'s account is now ${isActive ? 'active' : 'deactivated'}`,
      account: toAccount(user),
    });
  } catch (err) {
    res.status(500).json({ message: 'Could not update the account status' });
  }
};
