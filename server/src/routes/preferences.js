const router = require('express').Router();
const c = require('../controllers/preferenceController');

router.get('/ping', c.ping);

module.exports = router;
