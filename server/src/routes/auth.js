const router = require('express').Router();
const c = require('../controllers/authController');
const { protect } = require('../middleware/auth');

router.post('/login', c.login);
router.post('/logout', protect, c.logout);
router.get('/ping', c.ping);
router.post('/forgot-password', c.requestPasswordReset);
router.post('/verify-reset-otp', c.verifyPasswordResetOtp);
router.post('/reset-password', c.resetPassword);

module.exports = router;
