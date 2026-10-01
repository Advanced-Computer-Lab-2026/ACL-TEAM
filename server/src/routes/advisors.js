const router = require('express').Router();
const c = require('../controllers/advisorController');

router.get('/ping', c.ping);

module.exports = router;
