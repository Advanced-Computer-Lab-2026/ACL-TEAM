const express = require('express');
const router = express.Router();
const c = require('../controllers/courseController');

// TODO: add your existing auth + administrator-only middleware, for example:
// router.use(requireAuth, requireRole('administrator'));

router.get('/ping', c.ping);
router.get('/', c.listCourses);
router.post('/import', express.json({ limit: '2mb' }), c.importCourses);
router.delete('/:id', c.deleteCourse);

module.exports = router;