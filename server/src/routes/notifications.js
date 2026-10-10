const router = require('express').Router();
const c = require('../controllers/notificationController');
const { protect } = require('../middleware/auth');

router.get('/ping', c.ping);
router.get('/', protect, c.list);
router.get('/unread-count', protect, c.unreadCount);
router.patch('/read-all', protect, c.markAllRead);
router.patch('/:id/read', protect, c.markRead);

module.exports = router;
