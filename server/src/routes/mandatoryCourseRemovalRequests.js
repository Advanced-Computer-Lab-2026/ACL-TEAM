const router = require('express').Router();
const c = require('../controllers/mandatoryCourseRemovalRequestController');
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');

router.get('/', protect, authorize(ROLES.COORDINATOR), c.list);
router.post('/', protect, authorize(ROLES.ADVISOR), c.create);
router.get('/:id', protect, authorize(ROLES.COORDINATOR, ROLES.ADVISOR), c.get);
router.patch('/:id', protect, authorize(ROLES.COORDINATOR), c.decide);

module.exports = router;
