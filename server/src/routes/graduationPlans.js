const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');
const controller = require('../controllers/graduationPlanController');

router.get('/mine', protect, authorize(ROLES.ADVISOR), controller.listMine);
router.post('/mine/generate', protect, authorize(ROLES.ADVISOR), controller.generateMine);
router.post('/:studentId/generate', protect, authorize(ROLES.ADVISOR), controller.generateOne);
router.post('/:studentId/exit-exam', protect, authorize(ROLES.ADVISOR), controller.recordExitExamDecision);

module.exports = router;
