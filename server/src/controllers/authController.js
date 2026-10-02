const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const ROLES = require('../constants/roles');
const { sendPasswordResetOtp } = require('../services/emailService');

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_COOLDOWN_MS = 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;

const isStudent = (role) =>
  role === ROLES.NORMAL_STUDENT || role === ROLES.ADVISING_STUDENT;

const emailMatchesRole = (email, role) => {
  const domain = isStudent(role) ? '@student.guc.edu.eg' : '@guc.edu.eg';
  return Object.values(ROLES).includes(role) && email.endsWith(domain);
};

const resetRequestMessage =
  'If an active GUC account exists for that email, a reset code will be sent shortly.';

function hashOtp(email, otp) {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is not configured');

  return crypto
    .createHmac('sha256', secret)
    .update(`${email}:${otp}`)
    .digest('hex');
}

function invalidOtp(res) {
  return res.status(400).json({ message: 'The reset code is invalid or expired' });
}

exports.login = async (req, res) => {
  try {
    const email =
      typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    const password = typeof req.body.password === 'string' ? req.body.password : '';

    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const user = await User.findOne({ email }).select('+password');

    if (
      !user ||
      !(await user.comparePassword(password)) ||
      !emailMatchesRole(user.email, user.role)
    ) {
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    if (!user.isActive) {
      return res.status(403).json({ message: 'This account is deactivated' });
    }

    const token = jwt.sign({ id: user._id }, process.env.JWT_SECRET, {
      expiresIn: process.env.JWT_EXPIRES_IN || '1d',
    });

    return res.json({
      token,
      user: {
        id: user._id,
        fullName: user.fullName,
        email: user.email,
        role: user.role,
      },
    });
  } catch (err) {
    console.error('Login failed:', err.message);
    return res.status(500).json({ message: 'Could not log in' });
  }
};

exports.requestPasswordReset = async (req, res) => {
  const email =
    typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ message: 'Enter a valid email address' });
  }

  try {
    const user = await User.findOne({ email }).select(
      '+resetOtpHash +resetOtpExpires +resetOtpAttempts +resetOtpRequestedAt'
    );

    // Use the same response whether or not the account exists.
    if (!user || !user.isActive || !emailMatchesRole(user.email, user.role)) {
      return res.json({ message: resetRequestMessage });
    }

    const now = Date.now();
    if (
      user.resetOtpRequestedAt &&
      now - user.resetOtpRequestedAt.getTime() < OTP_COOLDOWN_MS
    ) {
      return res.json({ message: resetRequestMessage });
    }

    const otp = crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
    const otpHash = hashOtp(email, otp);

    user.resetOtpHash = otpHash;
    user.resetOtpExpires = new Date(now + OTP_TTL_MS);
    user.resetOtpAttempts = 0;
    user.resetOtpRequestedAt = new Date(now);
    await user.save();

    try {
      await sendPasswordResetOtp(email, otp);
    } catch (err) {
      // Remove the unusable code if email delivery failed.
      await User.updateOne(
        { _id: user._id, resetOtpHash: otpHash },
        {
          $unset: {
            resetOtpHash: 1,
            resetOtpExpires: 1,
            resetOtpAttempts: 1,
            resetOtpRequestedAt: 1,
          },
        }
      );
      console.error('Password reset email could not be sent:', err.message);
    }

    return res.json({ message: resetRequestMessage });
  } catch (err) {
    console.error('Password reset request failed:', err.message);
    return res.status(500).json({ message: 'Could not request a password reset' });
  }
};

exports.resetPassword = async (req, res) => {
  const email =
    typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const otp = typeof req.body.otp === 'string' ? req.body.otp.trim() : '';
  const newPassword =
    typeof req.body.newPassword === 'string' ? req.body.newPassword : '';

  if (!email || !/^\d{6}$/.test(otp) || newPassword.length < 8 || newPassword.length > 128) {
    return res.status(400).json({
      message: 'Enter the 6-digit code and a new password of 8 to 128 characters',
    });
  }

  try {
    const user = await User.findOne({ email }).select(
      '+resetOtpHash +resetOtpExpires +resetOtpAttempts'
    );

    if (
      !user ||
      !user.resetOtpHash ||
      !user.resetOtpExpires ||
      user.resetOtpExpires.getTime() <= Date.now() ||
      user.resetOtpAttempts >= MAX_OTP_ATTEMPTS
    ) {
      return invalidOtp(res);
    }

    const submittedHash = hashOtp(email, otp);
    const storedHash = Buffer.from(user.resetOtpHash, 'hex');
    const candidateHash = Buffer.from(submittedHash, 'hex');
    const matches =
      storedHash.length === candidateHash.length &&
      crypto.timingSafeEqual(storedHash, candidateHash);

    if (!matches) {
      await User.updateOne(
        {
          _id: user._id,
          resetOtpHash: user.resetOtpHash,
          resetOtpExpires: { $gt: new Date() },
          resetOtpAttempts: { $lt: MAX_OTP_ATTEMPTS },
        },
        { $inc: { resetOtpAttempts: 1 } }
      );
      return invalidOtp(res);
    }

    const passwordHash = await bcrypt.hash(newPassword, 10);
    const result = await User.updateOne(
      {
        _id: user._id,
        resetOtpHash: user.resetOtpHash,
        resetOtpExpires: { $gt: new Date() },
        resetOtpAttempts: { $lt: MAX_OTP_ATTEMPTS },
      },
      {
        $set: { password: passwordHash },
        $unset: {
          resetOtpHash: 1,
          resetOtpExpires: 1,
          resetOtpAttempts: 1,
          resetOtpRequestedAt: 1,
        },
      }
    );

    if (result.modifiedCount !== 1) return invalidOtp(res);

    return res.json({ message: 'Password reset successfully. You can now log in.' });
  } catch (err) {
    console.error('Password reset failed:', err.message);
    return res.status(500).json({ message: 'Could not reset the password' });
  }
};

exports.ping = (req, res) => res.json({ module: 'auth' });