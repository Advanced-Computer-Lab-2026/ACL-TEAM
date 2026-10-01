const router = require('express').Router();
const c = require('../controllers/studentController');

router.get('/ping', c.ping);

module.exports = router;
