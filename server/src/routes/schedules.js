const router = require('express').Router();
const c = require('../controllers/scheduleController');
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');

router.get('/ping', c.ping);
router.get('/me', protect, authorize(ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT), c.mySchedule);
router.get('/me/pdf', protect, authorize(ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT), c.mySchedulePdf);
router.get(
  '/student/:studentId',
  protect,
  authorize(ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR),
  c.studentSchedule
);

module.exports = router;
