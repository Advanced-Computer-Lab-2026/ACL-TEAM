const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');
const { startGoogleConnection, handleGoogleCallback, googleConnectionStatus,
  disconnectGoogle, syncGoogleSchedule } = require('../controllers/calendarController');

router.post('/google/connect',
  protect,
  authorize(ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT),
  startGoogleConnection);

// Authentication here comes from the single-use attempt and its browser cookie.
router.get('/google/callback', handleGoogleCallback);

router.get('/google/status', protect, authorize(ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT), googleConnectionStatus);
router.delete('/google/connection', protect, authorize(ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT), disconnectGoogle);
router.post('/google/sync', protect, authorize(ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT), syncGoogleSchedule);

module.exports = router;
