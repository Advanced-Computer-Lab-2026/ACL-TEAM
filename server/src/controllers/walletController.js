const User = require('../models/User');
const WalletTransaction = require('../models/WalletTransaction');
const ROLES = require('../constants/roles');
const recordWorkflowAction = require('../utils/recordWorkflowAction');
const { notifyPaymentSettlement } = require('../services/notificationService');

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

// POST /api/wallet/transactions  body: { eventType: 'payment' | 'deferred_charge' | 'refund', amount, reference, studentId? }
exports.recordSettlement = async (req, res) => {
  try {
    const allowedCallerRoles = [ROLES.ADVISING_STUDENT, ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR];
    if (!allowedCallerRoles.includes(req.user.role)) {
      return res.status(403).json({ message: 'You are not allowed to do this' });
    }

    const eventType = String(req.body?.eventType || req.body?.type || 'payment').trim().toLowerCase();
    if (!['payment', 'deferred_charge', 'deferred', 'refund'].includes(eventType)) {
      return res.status(400).json({ message: 'Event type must be payment, deferred_charge, or refund' });
    }

    const targetId = req.user.role === ROLES.ADVISING_STUDENT
      ? req.user._id
      : (req.body?.studentId || req.user._id);

    if (req.user.role === ROLES.ADVISING_STUDENT && req.body?.studentId && String(req.body.studentId) !== String(req.user._id)) {
      return res.status(403).json({ message: 'You can only manage your own wallet and payment choices' });
    }

    const student = await User.findById(targetId).select('_id fullName studentId email role walletBalance');
    if (!student || student.role !== ROLES.ADVISING_STUDENT) {
      return res.status(404).json({ message: 'Advising student not found' });
    }

    const amount = Number(req.body?.amount ?? 0);
    if (!Number.isFinite(amount) || amount < 0 || (eventType !== 'deferred_charge' && eventType !== 'deferred' && amount <= 0)) {
      return res.status(400).json({ message: 'Enter a valid positive amount' });
    }

    const reference = String(req.body?.reference || '').trim();
    let balanceAfter = Number(student.walletBalance || 0);
    let transaction = null;

    if (eventType === 'payment') {
      if (req.body?.useWallet !== false && balanceAfter < amount) {
        return res.status(400).json({ message: 'Insufficient wallet balance for this payment' });
      }
      if (req.body?.useWallet !== false) {
        balanceAfter -= amount;
      }
      student.walletBalance = balanceAfter;
      if (typeof student.save === 'function') await student.save();
      if (typeof WalletTransaction.create === 'function') {
        transaction = await WalletTransaction.create({
          student: student._id,
          type: 'payment',
          amount,
          balanceAfter,
          reference: reference || 'Schedule payment',
        });
      }
    } else if (eventType === 'refund') {
      balanceAfter += amount;
      student.walletBalance = balanceAfter;
      if (typeof student.save === 'function') await student.save();
      if (typeof WalletTransaction.create === 'function') {
        transaction = await WalletTransaction.create({
          student: student._id,
          type: 'refund',
          amount,
          balanceAfter,
          reference: reference || 'Schedule refund',
        });
      }
    }

    await recordWorkflowAction(req, student, 'settlement',
      eventType === 'refund' ? 'Refunded' : eventType.startsWith('deferred') ? 'Deferred' : 'Paid');
    await notifyPaymentSettlement(student, {
      eventType: eventType === 'deferred' ? 'deferred_charge' : eventType,
      amount,
      reference,
      balanceAfter,
      recordStudentId: student._id,
    });

    return res.status(201).json({
      message: eventType.startsWith('deferred')
        ? 'Charges deferred to the next installment.'
        : eventType === 'refund'
          ? 'Refund credited to wallet.'
          : 'Payment recorded.',
      balance: balanceAfter,
      transaction,
    });
  } catch (err) {
    console.error('Record wallet settlement failed:', err.message);
    return res.status(500).json({ message: 'Could not process wallet transaction' });
  }
};

exports.ping = (req, res) => res.json({ module: 'wallet' });
