const router = require('express').Router();
const c = require('../controllers/scheduleController');

router.get('/ping', c.ping);

module.exports = router;
