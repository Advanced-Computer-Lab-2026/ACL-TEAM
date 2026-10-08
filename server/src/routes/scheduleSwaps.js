const router = require('express').Router();
const controller = require('../controllers/scheduleSwapController');
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');

router.get('/ping', controller.ping);
router.get('/eligible', protect, authorize(ROLES.NORMAL_STUDENT), controller.eligibleGroups);

module.exports = router;
