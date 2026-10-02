const User = require('../models/User');
const WalletTransaction = require('../models/WalletTransaction');
const ROLES = require('../constants/roles');

// GET /api/wallet – current wallet balance for the Advising Student.
exports.getBalance = async (req, res) => {
  try {
    if (req.user.role !== ROLES.ADVISING_STUDENT) {
      return res.status(403).json({ message: 'You are not allowed to do this' });
    }

    const user = await User.findById(req.user._id).select('walletBalance');
    return res.json({ balance: user.walletBalance });
  } catch (err) {
    console.error('Get wallet balance failed:', err.message);
    return res.status(500).json({ message: 'Could not load wallet balance' });
  }
};

// GET /api/wallet/transactions – paginated transaction history (newest first).
// Query params: page (default 1), limit (default 20).
exports.getTransactions = async (req, res) => {
  try {
    if (req.user.role !== ROLES.ADVISING_STUDENT) {
      return res.status(403).json({ message: 'You are not allowed to do this' });
    }

    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const skip = (page - 1) * limit;

    const [transactions, total] = await Promise.all([
      WalletTransaction.find({ student: req.user._id })
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      WalletTransaction.countDocuments({ student: req.user._id }),
    ]);

    return res.json({
      transactions,
      page,
      limit,
      total,
      totalPages: Math.ceil(total / limit),
    });
  } catch (err) {
    console.error('Get wallet transactions failed:', err.message);
    return res.status(500).json({ message: 'Could not load transactions' });
  }
};

exports.ping = (req, res) => res.json({ module: 'wallet' });
