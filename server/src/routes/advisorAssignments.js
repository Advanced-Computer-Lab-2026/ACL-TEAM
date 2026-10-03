const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');
const c = require('../controllers/advisorAssignmentController');

// Req 14 - Coordinator only
router.use(protect, authorize(ROLES.COORDINATOR));
router.get('/:student', c.getAssignment);
router.patch('/:student', c.assignAdvisor);

module.exports = router;