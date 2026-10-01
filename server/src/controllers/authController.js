const jwt = require('jsonwebtoken');
const User = require('../models/User');
const ROLES = require('../constants/roles');

const isStudent = (role) =>
  role === ROLES.NORMAL_STUDENT || role === ROLES.ADVISING_STUDENT;

const emailMatchesRole = (email, role) =>
  isStudent(role) ? email.endsWith('@student.guc.edu.eg') : email.endsWith('@guc.edu.eg');

// Req 1 (basic version, Member 1 to complete/validate)
exports.login = async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }
    const user = await User.findOne({ email: email.toLowerCase() }).select('+password');
    if (!user || !(await user.comparePassword(password)) || !emailMatchesRole(user.email, user.role)) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }
    if (!user.isActive) return res.status(403).json({ message: 'This account is deactivated' });

    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, {
      expiresIn: process.env.JWT_EXPIRES_IN || '1d',
    });
    res.json({
      token,
      user: { id: user._id, fullName: user.fullName, email: user.email, role: user.role },
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// TODO Member 1: Req 2 (OTP password reset) and Req 3 (logout)
exports.ping = (req, res) => res.json({ module: 'auth' });
