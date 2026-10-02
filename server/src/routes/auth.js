const router = require('express').Router();
const c = require('../controllers/authController');

router.post('/login', c.login);
router.get('/ping', c.ping);
router.post('/forgot-password', c.requestPasswordReset);
router.post('/reset-password', c.resetPassword);

module.exports = router;
