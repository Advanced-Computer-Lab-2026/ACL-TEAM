const router = require('express').Router();
const c = require('../controllers/studentController');
const { details } = require('../controllers/studentDetailsController');
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');

router.get('/', protect, authorize(ROLES.COORDINATOR, ROLES.ADMINISTRATOR), c.list);
router.get('/ping', c.ping);

// Reqs 32, 33 - must stay above '/:studentId'
router.get(
  '/me/registered-courses',
  protect,
  authorize(ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT),
  require('../controllers/registeredCoursesController').myRegisteredCourses
);

// Req 9 - keep this LAST, because '/:studentId' matches anything
router.get('/:studentId', protect, authorize(ROLES.COORDINATOR, ROLES.ADMINISTRATOR), details);

module.exports = router;