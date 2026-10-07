const express = require('express');
const router = express.Router();
const c = require('../controllers/courseController');
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');

// TODO: add your existing auth + administrator-only middleware, for example:
// router.use(requireAuth, requireRole('administrator'));

router.get('/ping', c.ping);
router.get('/', protect, c.listCourses);
router.get('/:id', protect, c.getCourse);

// Administrator only
router.post('/import', protect, authorize(ROLES.ADMINISTRATOR), express.json({ limit: '2mb' }), c.importCourses);
router.post('/', protect, authorize(ROLES.ADMINISTRATOR), c.createCourse);
router.put('/:id', protect, authorize(ROLES.ADMINISTRATOR), c.updateCourse);
router.delete('/:id', protect, authorize(ROLES.ADMINISTRATOR), c.deleteCourse);


module.exports = router;