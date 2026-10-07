const router = require('express').Router();
const c = require('../controllers/userController');
const { protect } = require('../middleware/auth');

router.get('/ping', c.ping);
router.get('/profile', protect, c.getProfile);

// Req 10 - Member 6: activate or deactivate an account (Administrator only)
const account = require('../controllers/accountController');
const auth = require('../middleware/auth');
const adminOnly = [auth.protect, auth.authorize(require('../constants/roles').ADMINISTRATOR)];
router.get('/:id/account', adminOnly, account.getAccount);
router.patch('/:id/status', adminOnly, account.setAccountStatus);

module.exports = router;
