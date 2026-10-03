const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');
const c = require('../controllers/myAdvisorController');

// Req 15 - Advising Student only
router.get('/', protect, authorize(ROLES.ADVISING_STUDENT), c.getMyAdvisor);

module.exports = router;