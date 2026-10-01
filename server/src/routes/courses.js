const router = require('express').Router();
const c = require('../controllers/courseController');

router.get('/ping', c.ping);

module.exports = router;
