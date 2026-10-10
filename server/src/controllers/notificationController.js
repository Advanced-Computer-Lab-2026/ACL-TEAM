const Notification = require('../models/Notification');

// GET /api/notifications – all notifications for the authenticated user,
// sorted newest-first, each carrying a read flag.
exports.list = async (req, res) => {
  try {
    const notifications = await Notification.find({ user: req.user._id })
      .sort({ createdAt: -1 })
      .lean();

    return res.json(notifications);
  } catch (err) {
    console.error('List notifications failed:', err.message);
    return res.status(500).json({ message: 'Could not load notifications' });
  }
};

// GET /api/notifications/unread-count – how many of the authenticated user's
// notifications are unread. Cheap enough for the header badge to poll.
exports.unreadCount = async (req, res) => {
  try {
    const count = await Notification.countDocuments({ user: req.user._id, read: false });
    return res.json({ count });
  } catch (err) {
    console.error('Count unread notifications failed:', err.message);
    return res.status(500).json({ message: 'Could not load notifications' });
  }
};

// PATCH /api/notifications/:id/read – mark a single notification as read.
exports.markRead = async (req, res) => {
  try {
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, user: req.user._id },
      { read: true },
      { new: true }
    );

    if (!notification) {
      return res.status(404).json({ message: 'Notification not found' });
    }

    return res.json(notification);
  } catch (err) {
    console.error('Mark notification read failed:', err.message);
    return res.status(500).json({ message: 'Could not update notification' });
  }
};

// PATCH /api/notifications/read-all – mark every notification for this user as read.
exports.markAllRead = async (req, res) => {
  try {
    await Notification.updateMany(
      { user: req.user._id, read: false },
      { read: true }
    );

    return res.json({ message: 'All notifications marked as read' });
  } catch (err) {
    console.error('Mark all read failed:', err.message);
    return res.status(500).json({ message: 'Could not update notifications' });
  }
};

exports.ping = (req, res) => res.json({ module: 'notifications' });
