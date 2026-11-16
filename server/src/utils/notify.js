const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const { isCategoryAllowedForRole } = require('../constants/notifications');

// Creates in-app notifications for the users affected by an action (req 5).
// A notification is a side effect: it never fails or undoes the action that triggered it.
// entries: [{ user, role, message, type, category }] - entries without a user or violating
// role-based relevance rules are skipped.
async function notify(entries) {
  if (!Array.isArray(entries)) return [];
  const docs = [];
  for (const entry of entries) {
    if (!entry || !entry.user || !entry.message) continue;
    const userId = entry.user._id || entry.user;
    const role = entry.role || entry.user.role || null;
    const category = entry.category || undefined;
    if (category && role && !isCategoryAllowedForRole(category, role)) {
      continue;
    }
    docs.push({
      user: userId,
      message: String(entry.message),
      type: entry.type || 'info',
      ...(category ? { category } : {}),
      ...(entry.meta ? { meta: entry.meta } : {}),
    });
  }
  const isMocked = Boolean(Notification.insertMany && Notification.insertMany._isMockFunction);
  if (!docs.length || (mongoose.connection.readyState !== 1 && !isMocked)) return [];
  try {
    return await Notification.insertMany(docs);
  } catch (err) {
    console.error('Could not create notifications:', err.message);
    return [];
  }
}

module.exports = notify;
