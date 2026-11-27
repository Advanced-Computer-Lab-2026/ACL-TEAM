const User = require('../models/User');
const WalletTransaction = require('../models/WalletTransaction');
const ROLES = require('../constants/roles');
const recordWorkflowAction = require('../utils/recordWorkflowAction');
const { notifyPaymentSettlement } = require('../services/notificationService');
const stripe = require('../services/stripeCheckout');

// Wallet top-ups by card through Stripe Checkout (test mode). Students enter their card on
// Stripe's page, so card numbers, CVVs and gateway passwords are never accepted, stored or logged.
const TOP_UP_MIN = 100;
const TOP_UP_MAX = 50000;
const OBJECT_ID = /^[a-f\d]{24}$/i;
const CARD_FIELDS = /(card|cvv|cvc|expir|password|secret|^pan$)/i;
const OUTCOME_STATUS = { success: 'Completed', failure: 'Failed', cancel: 'Cancelled' };
const hasCardFields = (body) => Object.keys(body || {}).some((key) => CARD_FIELDS.test(key));
const TOP_UP_MESSAGE = {
  Completed: (tx) => `${tx.amount.toLocaleString()} EGP added to your wallet.`,
  Failed: () => 'The payment did not go through. Nothing was added to your wallet.',
  Cancelled: () => 'You cancelled the payment. Nothing was added to your wallet.',
  Pending: () => 'Stripe has not confirmed this payment yet. Check again in a moment.',
};

// Asks Stripe how a pending top-up ended and records it once. Only the caller that moves the row
// out of Pending credits the wallet, so returning to the page twice never adds the money twice.
async function settleTopUp(tx, { cancel = false } = {}) {
  const outcome = await stripe.resolveCheckout(tx.gatewayReference,
    { amount: tx.amount, metadataKey: 'transactionId', id: tx._id }, { cancel });
  if (outcome === 'pending') return tx;
  const claimed = await WalletTransaction.findOneAndUpdate(
    { _id: tx._id, status: 'Pending' }, { status: OUTCOME_STATUS[outcome] }, { new: true });
  if (!claimed) return WalletTransaction.findById(tx._id);

  if (outcome !== 'success') {
    claimed.balanceAfter = (await User.findById(tx.student).select('walletBalance'))?.walletBalance || 0;
    return claimed.save();
  }
  const student = await User.findByIdAndUpdate(tx.student, { $inc: { walletBalance: claimed.amount } }, { new: true })
    .select('_id fullName studentId email role walletBalance');
  claimed.balanceAfter = student.walletBalance;
  await claimed.save();
  try {
    await notifyPaymentSettlement(student, {
      eventType: 'top_up', amount: claimed.amount, balanceAfter: student.walletBalance, recordStudentId: student._id,
    });
  } catch (err) {
    console.error('Could not notify the student of the top-up:', err.message);
  }
  return claimed;
}

const gatewayFail = (res, err, fallback) => {
  if (err instanceof stripe.GatewayError) return res.status(err.status).json({ message: err.message });
  console.error(`${fallback}:`, err.message);
  return res.status(500).json({ message: fallback });
};

// GET /api/wallet – current wallet balance for the Advising Student.
exports.getBalance = async (req, res) => {
  try {
    if (req.user.role !== ROLES.ADVISING_STUDENT) {
      return res.status(403).json({ message: 'You are not allowed to do this' });
    }

    const user = await User.findById(req.user._id).select('walletBalance');
    // gatewayAvailable: whether adding funds by card is set up (a Stripe test key on the server)
    return res.json({ balance: user.walletBalance, gatewayAvailable: stripe.isConfigured() });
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

// POST /api/wallet/top-up/gateway  body: { amount }
// Opens a Stripe checkout and returns its URL. Nothing is added to the wallet until Stripe confirms.
exports.startTopUp = async (req, res) => {
  try {
    if (hasCardFields(req.body)) {
      return res.status(400).json({ message: 'Card details are never sent to this system. Enter them only on the payment gateway.' });
    }
    if (!stripe.isConfigured()) return res.status(503).json({ message: 'The payment gateway is not set up yet' });
    const amount = Number(req.body?.amount);
    if (!Number.isInteger(amount) || amount < TOP_UP_MIN || amount > TOP_UP_MAX) {
      return res.status(400).json({ message: `Enter a whole amount from ${TOP_UP_MIN.toLocaleString()} to ${TOP_UP_MAX.toLocaleString()} EGP` });
    }

    // One open checkout at a time: an older one is closed at Stripe first (or kept, if it was paid)
    const open = await WalletTransaction.find({ student: req.user._id, type: 'top_up', status: 'Pending' });
    for (const old of open) {
      await settleTopUp(old, { cancel: true })
        .catch(() => WalletTransaction.updateOne({ _id: old._id, status: 'Pending' }, { status: 'Cancelled' }));
    }

    const student = await User.findById(req.user._id).select('walletBalance');
    const tx = await WalletTransaction.create({
      student: req.user._id,
      type: 'top_up',
      amount,
      balanceAfter: Number(student.walletBalance || 0),
      status: 'Pending',
      reference: 'Wallet top-up by card',
    });
    let session;
    try {
      session = await stripe.createCheckout({
        amount,
        name: 'Wallet top-up',
        description: `Adds ${amount.toLocaleString()} EGP to your advising wallet`,
        returnPath: '/advising-student/wallet',
        reference: String(tx._id),
        metadata: { kind: 'wallet_top_up', transactionId: String(tx._id) },
        idempotencyKey: `wallet-top-up-${tx._id}`,
      });
    } catch (err) {
      await WalletTransaction.deleteOne({ _id: tx._id, status: 'Pending' }); // it never reached Stripe
      throw err;
    }
    tx.gatewayReference = session.id;
    tx.reference = `Wallet top-up by card (Stripe ${session.id.slice(-8)})`;
    await tx.save();
    return res.status(201).json({ message: 'Opening Stripe checkout', checkout: { url: session.url, transactionId: tx._id, amount } });
  } catch (err) {
    return gatewayFail(res, err, 'Could not open the payment gateway');
  }
};

// POST /api/wallet/top-up/gateway/complete  body: { transactionId, cancel }
// Called when Stripe sends the student back. The result comes from Stripe, not from the browser;
// cancel only says the student used Stripe's back link, so the checkout is closed.
exports.completeTopUp = async (req, res) => {
  try {
    if (hasCardFields(req.body)) {
      return res.status(400).json({ message: 'Card details are never sent to this system. Enter them only on the payment gateway.' });
    }
    const transactionId = String(req.body?.transactionId || '');
    if (!OBJECT_ID.test(transactionId)) return res.status(400).json({ message: 'Unknown checkout' });
    let tx = await WalletTransaction.findOne({ _id: transactionId, student: req.user._id, type: 'top_up' });
    if (!tx || !tx.gatewayReference) return res.status(404).json({ message: 'Unknown checkout' });

    if (tx.status === 'Pending') tx = await settleTopUp(tx, { cancel: req.body?.cancel === true });
    const balance = (await User.findById(req.user._id).select('walletBalance'))?.walletBalance || 0;
    return res.status(tx.status === 'Pending' ? 202 : 200).json({
      message: TOP_UP_MESSAGE[tx.status](tx), status: tx.status, balance, transaction: tx,
    });
  } catch (err) {
    return gatewayFail(res, err, 'Could not finish the gateway payment');
  }
};

exports.ping = (req, res) => res.json({ module: 'wallet' });
