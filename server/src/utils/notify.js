const mongoose = require('mongoose');
const Notification = require('../models/Notification');

// Creates in-app notifications for the users affected by an action (req 5).
// A notification is a side effect: it never fails or undoes the action that triggered it.
// entries: [{ user, message, type }] - entries without a user are skipped.
async function notify(entries) {
  const docs = entries.filter((entry) => entry && entry.user);
  if (!docs.length || mongoose.connection.readyState !== 1) return;
  try {
    await Notification.insertMany(docs.map(({ user, message, type = 'info' }) => ({ user, message, type })));
  } catch (err) {
    console.error('Could not create notifications:', err.message);
  }
}

module.exports = notify;
