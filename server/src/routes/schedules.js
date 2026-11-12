const router = require('express').Router();
const c = require('../controllers/scheduleController');
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');

router.get('/ping', c.ping);
router.get('/me', protect, authorize(ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT), c.mySchedule);
router.get('/me/pdf', protect, authorize(ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT), c.mySchedulePdf);
// Reqs 40–48: student requests and assigned-staff review.
const changes = require('../controllers/slotChangeController');
const studentOnly = [protect, authorize(ROLES.ADVISING_STUDENT)];
const requestReaders = [protect, authorize(ROLES.ADVISING_STUDENT, ROLES.ADVISOR, ROLES.COORDINATOR)];
router.get('/slot-change-context', ...studentOnly, changes.context);
router.get('/slot-change-requests', ...requestReaders, changes.list);
router.post('/slot-change-requests', ...studentOnly, changes.submit);
router.get('/slot-change-requests/:requestId', ...requestReaders, changes.detail);
router.delete('/slot-change-requests/:requestId', ...studentOnly, changes.withdraw);
router.patch('/slot-change-requests/:requestId/withdraw', ...studentOnly, changes.withdraw);
router.patch('/slot-change-requests/:requestId/decision', protect, authorize(ROLES.ADVISOR, ROLES.COORDINATOR), changes.decide);
router.get(
  '/student/:studentId',
  protect,
  authorize(ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR),
  c.studentSchedule
);

module.exports = router;
