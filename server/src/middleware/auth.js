const jwt = require('jsonwebtoken');
const User = require('../models/User');

const getJwtSecret = () => (process.env.JWT_SECRET || 'supersecretjwtkey_acl2026_dev').trim();

// Requires a valid Bearer token and an active account. Sets req.user.
exports.protect = async (req, res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ message: 'Not logged in' });

  try {
    const { id, tokenVersion = 0 } = jwt.verify(token, getJwtSecret());
    const user = await User.findById(id).select('+tokenVersion');
    if (
      !user ||
      !user.isActive ||
      (user.tokenVersion || 0) !== tokenVersion
    ) {
      return res.status(401).json({ message: 'Account not found or inactive' });
    }
    req.user = user;
    next();
  } catch (err) {
    res.status(401).json({ message: 'Invalid or expired token' });
  }
};

// Usage: router.get('/', protect, authorize(ROLES.ADMINISTRATOR), handler)
exports.authorize = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user.role)) {
    return res.status(403).json({ message: 'You are not allowed to do this' });
  }
  next();
};
