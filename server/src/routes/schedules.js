const router = require('express').Router();
const c = require('../controllers/scheduleController');
const { protect } = require('../middleware/auth');

router.get('/me', protect, c.getMySchedule);
router.get('/students/:studentId', protect, c.getStudentSchedule);

module.exports = router;
