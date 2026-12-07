const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');
const User = require('../models/User');
const LoginActivity = require('../models/LoginActivity');
const ROLES = require('../constants/roles');
const { sendPasswordResetOtp } = require('../services/emailService');

async function recordLoginActivity(req, { email, user = null, role = null, success, reason = '' }) {
  const isMocked = Boolean(LoginActivity.create && LoginActivity.create._isMockFunction);
  if (mongoose.connection.readyState !== 1 && !isMocked) return;
  try {
    const forwarded = req.headers?.['x-forwarded-for'];
    const ipAddress = typeof forwarded === 'string' && forwarded.trim()
      ? forwarded.split(',')[0].trim()
      : (req.ip || req.socket?.remoteAddress || '');
    const userAgent = typeof req.headers?.['user-agent'] === 'string' ? req.headers['user-agent'].slice(0, 300) : '';
    await LoginActivity.create({
      email: email || '(missing email)',
      user: user?._id || user || null,
      role: role || user?.role || null,
      success: Boolean(success),
      reason,
      ipAddress,
      userAgent,
    });
  } catch (err) {
    console.error('Could not record login activity:', err.message);
  }
}

const OTP_TTL_MS = 10 * 60 * 1000;
const OTP_COOLDOWN_MS = 60 * 1000;
const MAX_OTP_ATTEMPTS = 5;
const RESET_GRANT_TTL_MS = 10 * 60 * 1000;
const getJwtSecret = () => (process.env.JWT_SECRET || 'supersecretjwtkey_acl2026_dev').trim();

const isStudent = (role) =>
  role === ROLES.NORMAL_STUDENT || role === ROLES.ADVISING_STUDENT;

const emailMatchesRole = (email, role) => {
  const domain = isStudent(role) ? '@student.guc.edu.eg' : '@guc.edu.eg';
  return Object.values(ROLES).includes(role) && email.endsWith(domain);
};

const isGucEmail = (email) =>
  email.endsWith('@guc.edu.eg') || email.endsWith('@student.guc.edu.eg');

const resetRequestMessage =
  'If an active GUC account exists for that email, a reset code will be sent shortly.';

function hashOtp(email, otp) {
  const secret = getJwtSecret();
  if (!secret) throw new Error('JWT_SECRET is not configured');

  return crypto
    .createHmac('sha256', secret)
    .update(`${email}:${otp}`)
    .digest('hex');
}

function hashResetGrant(email, resetToken) {
  const secret = getJwtSecret();
  if (!secret) throw new Error('JWT_SECRET is not configured');

  return crypto
    .createHmac('sha256', secret)
    .update(`password-reset:${email}:${resetToken}`)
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
      await recordLoginActivity(req, { email, success: false, reason: 'Missing email or password' });
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const user = await User.findOne({ email }).select('+password +tokenVersion');

    if (
      !user ||
      !(await user.comparePassword(password)) ||
      !emailMatchesRole(user.email, user.role)
    ) {
      await recordLoginActivity(req, { email, user: user || null, success: false, reason: 'Invalid email or password' });
      return res.status(401).json({ message: 'Invalid email or password' });
    }

    if (!user.isActive) {
      await recordLoginActivity(req, { email, user, success: false, reason: 'Account deactivated' });
      return res.status(403).json({ message: 'This account is deactivated' });
    }

    const token = jwt.sign(
      { id: user._id, tokenVersion: user.tokenVersion || 0 },
      getJwtSecret(),
      {
        expiresIn: process.env.JWT_EXPIRES_IN || '1d',
      }
    );

    await recordLoginActivity(req, { email: user.email, user, success: true, reason: 'Login successful' });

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

exports.logout = async (req, res) => {
  try {
    await User.updateOne({ _id: req.user._id }, { $inc: { tokenVersion: 1 } });
    return res.json({ message: 'Logged out successfully' });
  } catch (err) {
    console.error('Logout failed:', err.message);
    return res.status(500).json({ message: 'Could not log out on the server' });
  }
};

exports.requestPasswordReset = async (req, res) => {
  const email =
    typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return res.status(400).json({ message: 'Enter a valid email address' });
  }
  if (!isGucEmail(email)) {
    return res.status(400).json({ message: 'Use your GUC email address' });
  }

  try {
    const user = await User.findOne({ email }).select(
      '+resetOtpHash +resetOtpExpires +resetOtpAttempts +resetOtpRequestedAt +resetGrantHash +resetGrantExpires'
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
    user.resetGrantHash = undefined;
    user.resetGrantExpires = undefined;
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
            resetGrantHash: 1,
            resetGrantExpires: 1,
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

exports.verifyPasswordResetOtp = async (req, res) => {
  const email =
    typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const otp = typeof req.body.otp === 'string' ? req.body.otp.trim() : '';

  if (!isGucEmail(email) || !/^\d{6}$/.test(otp)) {
    return res.status(400).json({
      message: 'Enter a GUC email address and the 6-digit reset code',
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

    const resetToken = crypto.randomBytes(32).toString('hex');
    const resetGrantHash = hashResetGrant(email, resetToken);
    const result = await User.updateOne(
      {
        _id: user._id,
        resetOtpHash: user.resetOtpHash,
        resetOtpExpires: { $gt: new Date() },
        resetOtpAttempts: { $lt: MAX_OTP_ATTEMPTS },
      },
      {
        $set: {
          resetGrantHash,
          resetGrantExpires: new Date(Date.now() + RESET_GRANT_TTL_MS),
        },
        $unset: {
          resetOtpHash: 1,
          resetOtpExpires: 1,
          resetOtpAttempts: 1,
          resetOtpRequestedAt: 1,
        },
      }
    );

    if (result.modifiedCount !== 1) return invalidOtp(res);

    return res.json({
      resetToken,
      message: 'Code verified. Enter your new password.',
    });
  } catch (err) {
    console.error('Reset code verification failed:', err.message);
    return res.status(500).json({ message: 'Could not verify the reset code' });
  }
};

exports.resetPassword = async (req, res) => {
  const email =
    typeof req.body.email === 'string' ? req.body.email.trim().toLowerCase() : '';
  const resetToken =
    typeof req.body.resetToken === 'string' ? req.body.resetToken.trim() : '';
  const newPassword =
    typeof req.body.newPassword === 'string' ? req.body.newPassword : '';

  if (
    !isGucEmail(email) ||
    !/^[\da-f]{64}$/i.test(resetToken) ||
    newPassword.length < 8 ||
    newPassword.length > 128
  ) {
    return res.status(400).json({
      message: 'Enter a GUC email address, reset token, and a password of 8 to 128 characters',
    });
  }

  try {
    const resetGrantHash = hashResetGrant(email, resetToken);
    const passwordHash = await bcrypt.hash(newPassword, 10);
    const result = await User.updateOne(
      {
        email,
        resetGrantHash,
        resetGrantExpires: { $gt: new Date() },
        isActive: true,
      },
      {
        $set: { password: passwordHash },
        $inc: { tokenVersion: 1 },
        $unset: {
          resetGrantHash: 1,
          resetGrantExpires: 1,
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

// GET /api/auth/login-activity?search=&status=success|failed&limit=100 (Administrator only)
exports.listLoginActivity = async (req, res) => {
  try {
    const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
    const status = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : '';
    if (status && !['success', 'failed'].includes(status)) {
      return res.status(400).json({ message: 'Status filter must be success or failed' });
    }
    const rawLimit = Number(req.query.limit);
    const limit = Number.isInteger(rawLimit) && rawLimit > 0 ? Math.min(rawLimit, 500) : 200;

    const filter = {};
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      filter.email = new RegExp(escaped, 'i');
    }
    if (status === 'success') filter.success = true;
    else if (status === 'failed') filter.success = false;

    const [activities, total, successful, unsuccessful] = await Promise.all([
      LoginActivity.find(filter)
        .populate('user', 'fullName role')
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean(),
      LoginActivity.countDocuments(filter),
      LoginActivity.countDocuments({ ...filter, success: true }),
      LoginActivity.countDocuments({ ...filter, success: false }),
    ]);

    return res.json({
      activities: (activities || []).map((entry) => ({
        _id: entry._id,
        email: entry.email,
        userName: entry.user?.fullName || null,
        role: entry.role || entry.user?.role || null,
        success: Boolean(entry.success),
        reason: entry.reason || (entry.success ? 'Login successful' : 'Login failed'),
        ipAddress: entry.ipAddress || '',
        createdAt: entry.createdAt,
      })),
      total,
      summary: { total, successful, unsuccessful },
    });
  } catch (err) {
    console.error('Could not load login activity:', err.message);
    return res.status(500).json({ message: 'Could not load login activity' });
  }
};

exports.ping = (req, res) => res.json({ module: 'auth' });
