const mongoose = require('mongoose');

const walletTransactionSchema = new mongoose.Schema(
  {
    student: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    type: { type: String, enum: ['refund', 'payment', 'deferred_charge', 'top_up'], required: true },
    amount: { type: Number, required: true },
    balanceAfter: { type: Number, required: true },
    reference: String,
    // Only a top-up through the sandbox gateway passes through Pending; every other row is Completed
    // when it is written. Failed and cancelled top-ups stay in the history without changing the balance.
    status: { type: String, enum: ['Pending', 'Completed', 'Failed', 'Cancelled'], default: 'Completed' },
    gatewayReference: String, // sandbox gateway's id, never card data
  },
  { timestamps: true }
);

walletTransactionSchema.index({ student: 1, createdAt: -1 });

module.exports = mongoose.model('WalletTransaction', walletTransactionSchema);
