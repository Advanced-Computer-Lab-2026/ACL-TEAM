const express = require('express');
const router = express.Router();
const c = require('../controllers/courseController');
const importer = require('../controllers/courseImportController');

// TODO: add your existing auth + administrator-only middleware, for example:
// router.use(requireAuth, requireRole('administrator'));

router.get('/ping', c.ping);

router.get('/', importer.listCourses);
router.post('/import', express.json({ limit: '2mb' }), importer.importCourses);

module.exports = router;
