const router = require('express').Router();
const c = require('../controllers/scheduleController');
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');

router.get('/ping', c.ping);
router.get('/me', protect, authorize(ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT), c.mySchedule);
router.get('/me/pdf', protect, authorize(ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT), c.mySchedulePdf);
router.get(
  '/slot-change-requests',
  protect,
  authorize(ROLES.ADVISING_STUDENT, ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR),
  c.listSlotChangeRequests
);
router.post(
  '/slot-change-requests',
  protect,
  authorize(ROLES.ADVISING_STUDENT),
  c.submitSlotChangeRequest
);
router.delete(
  '/slot-change-requests/:requestId',
  protect,
  authorize(ROLES.ADVISING_STUDENT),
  c.withdrawSlotChangeRequest
);
router.patch(
  '/slot-change-requests/:requestId/withdraw',
  protect,
  authorize(ROLES.ADVISING_STUDENT),
  c.withdrawSlotChangeRequest
);
router.patch(
  '/slot-change-requests/:requestId/decision',
  protect,
  authorize(ROLES.ADVISOR, ROLES.COORDINATOR),
  c.decideSlotChangeRequest
);
router.get(
  '/student/:studentId',
  protect,
  authorize(ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR),
  c.studentSchedule
);

module.exports = router;
