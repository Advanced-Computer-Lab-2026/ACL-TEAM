const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');
const c = require('../controllers/gpaPlannerController');

// Probation early-warning and recovery planner
const students = [protect, authorize(ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT)];
router.get('/me', students, c.getMine);
router.post('/me/preview', students, c.previewMine);
router.put('/me', students, c.saveMine);
router.get('/watchlist', protect, authorize(ROLES.ADVISOR, ROLES.COORDINATOR), c.watchlist);

module.exports = router;
