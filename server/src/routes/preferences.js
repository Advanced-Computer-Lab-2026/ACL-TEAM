const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');
const c = require('../controllers/preferenceController');

router.get('/ping', c.ping);

// Req 57 - Advising Student
router.get('/me', protect, authorize(ROLES.ADVISING_STUDENT), c.getMine);
router.put('/me', protect, authorize(ROLES.ADVISING_STUDENT), c.saveMine);

// Req 58 - Advisor, Coordinator
router.get('/student/:student', protect, authorize(ROLES.ADVISOR, ROLES.COORDINATOR), c.getForStudent);

module.exports = router;