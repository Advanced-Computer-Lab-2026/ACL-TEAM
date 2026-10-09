const router = require('express').Router();
const c = require('../controllers/historyController');
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');

router.get('/ping', c.ping);
router.get('/me', protect, authorize(ROLES.ADVISING_STUDENT, ROLES.NORMAL_STUDENT), c.myAcademicHistory);
router.get(
  '/student/:studentId',
  protect,
  authorize(ROLES.ADVISOR, ROLES.COORDINATOR),
  c.studentAcademicHistory
);
router.get(
  '/student/:studentId/mandatory-courses',
  protect,
  authorize(ROLES.ADVISOR, ROLES.COORDINATOR),
  c.mandatoryCourses
);

module.exports = router;
