const router = require('express').Router();
const c = require('../controllers/courseController');
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');

router.get('/ping', c.ping);
router.get('/', protect, c.listCourses);
router.get('/:id', protect, c.getCourse);
router.post('/', protect, authorize(ROLES.ADMINISTRATOR), c.createCourse);
router.put('/:id', protect, authorize(ROLES.ADMINISTRATOR), c.updateCourse);

module.exports = router;
