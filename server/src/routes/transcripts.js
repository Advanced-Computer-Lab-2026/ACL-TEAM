const router = require('express').Router();
const controller = require('../controllers/TranscriptController');
const { protect } = require('../middleware/auth');

router.get('/years', protect, controller.years);
router.get('/pdf', protect, controller.pdf);
router.get('/', protect, controller.transcript);

module.exports = router;