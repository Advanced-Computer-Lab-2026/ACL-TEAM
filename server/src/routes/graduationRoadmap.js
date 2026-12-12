const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');
const c = require('../controllers/graduationRoadmapController');

// Graduation roadmap with delay impact
router.get('/me', protect, authorize(ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT), c.mine);
router.get('/student/:studentId', protect, authorize(ROLES.ADVISOR, ROLES.COORDINATOR), c.forStudent);

module.exports = router;
