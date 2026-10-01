const router = require('express').Router();
const c = require('../controllers/notificationController');

router.get('/ping', c.ping);

module.exports = router;
