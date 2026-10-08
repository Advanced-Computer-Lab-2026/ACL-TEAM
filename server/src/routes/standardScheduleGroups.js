const router = require('express').Router();
const controller = require('../controllers/standardScheduleGroupController');
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');

router.get('/ping', controller.ping);
router.get('/', protect, authorize(ROLES.COORDINATOR), controller.listPublished);
router.put('/:groupId/students/:studentId', protect, authorize(ROLES.COORDINATOR), controller.assignStudent);

module.exports = router;
