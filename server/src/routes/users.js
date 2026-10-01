const router = require('express').Router();
const c = require('../controllers/userController');

router.get('/ping', c.ping);

module.exports = router;
