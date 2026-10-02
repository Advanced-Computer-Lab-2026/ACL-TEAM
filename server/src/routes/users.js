const router = require('express').Router();
const c = require('../controllers/userController');
const { protect } = require('../middleware/auth');

router.get('/ping', c.ping);
router.get('/profile', protect, c.getProfile);

module.exports = router;
