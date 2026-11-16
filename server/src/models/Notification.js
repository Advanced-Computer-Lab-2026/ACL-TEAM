const mongoose = require('mongoose');
const { NOTIFICATION_CATEGORIES } = require('../constants/notifications');

const notificationSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    message: { type: String, required: true },
    type: { type: String, enum: ['info', 'warning', 'success', 'error'], default: 'info' },
    category: { type: String, enum: Object.values(NOTIFICATION_CATEGORIES), default: NOTIFICATION_CATEGORIES.GENERAL },
    read: { type: Boolean, default: false },
    // What the notification is about, so the UI can show who and link to the item (Coordinator actions)
    meta: {
      entityType: { type: String },
      entityId: { type: String },
      studentName: { type: String },
      studentId: { type: String },
    },
    reminderKey: { type: String },
  },
  { timestamps: true }
);

notificationSchema.index({ user: 1, createdAt: -1 });
notificationSchema.index({ reminderKey: 1 }, { unique: true, sparse: true });

module.exports = mongoose.model('Notification', notificationSchema);
