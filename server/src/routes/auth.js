const router = require('express').Router();
const c = require('../controllers/authController');
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');

router.post('/login', c.login);
router.post('/logout', protect, c.logout);
router.get('/login-activity', protect, authorize(ROLES.ADMINISTRATOR), c.listLoginActivity);
router.get('/ping', c.ping);
router.post('/forgot-password', c.requestPasswordReset);
router.post('/verify-reset-otp', c.verifyPasswordResetOtp);
router.post('/reset-password', c.resetPassword);

module.exports = router;
