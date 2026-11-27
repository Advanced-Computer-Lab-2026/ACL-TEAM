const router = require('express').Router();
const c = require('../controllers/walletController');
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');

router.get('/ping', c.ping);
router.get('/', protect, authorize(ROLES.ADVISING_STUDENT), c.getBalance);
router.get('/transactions', protect, authorize(ROLES.ADVISING_STUDENT), c.getTransactions);
router.post(
  '/transactions',
  protect,
  authorize(ROLES.ADVISING_STUDENT, ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR),
  c.recordSettlement
);
router.post(
  '/settle',
  protect,
  authorize(ROLES.ADVISING_STUDENT, ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR),
  c.recordSettlement
);
// Add funds through the sandbox payment gateway: open a checkout, then report its outcome
router.post('/top-up/gateway', protect, authorize(ROLES.ADVISING_STUDENT), c.startTopUp);
router.post('/top-up/gateway/complete', protect, authorize(ROLES.ADVISING_STUDENT), c.completeTopUp);

module.exports = router;
