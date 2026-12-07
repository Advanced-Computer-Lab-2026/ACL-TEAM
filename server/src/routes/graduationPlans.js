const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');
const controller = require('../controllers/graduationPlanController');

router.get('/mine', protect, authorize(ROLES.ADVISOR), controller.listMine);
router.get('/', protect, authorize(ROLES.COORDINATOR), controller.listSubmitted);
router.get('/me/exit-exam', protect, authorize(ROLES.ADVISING_STUDENT), controller.myExitExamRequest);
router.get('/me/comparison', protect, authorize(ROLES.ADVISING_STUDENT), controller.myStudyPlanComparison);
router.get('/:studentId/view', protect, authorize(ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADVISING_STUDENT), controller.getOne);
router.put('/:studentId', protect, authorize(ROLES.ADVISOR, ROLES.COORDINATOR), controller.updateOne);
router.patch('/:studentId', protect, authorize(ROLES.ADVISOR, ROLES.COORDINATOR), controller.updateOne);
router.delete('/:studentId', protect, authorize(ROLES.ADVISOR), controller.deleteOne);
// Creates a blank draft for the Advisor to fill in (req 103); the path is kept from the old generator.
router.post('/:studentId/generate', protect, authorize(ROLES.ADVISOR), controller.createOne);
router.post('/:studentId/exit-exam', protect, authorize(ROLES.ADVISOR), controller.recordExitExamDecision);

module.exports = router;
