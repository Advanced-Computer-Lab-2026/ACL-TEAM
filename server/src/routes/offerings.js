const router = require('express').Router();
const c = require('../controllers/offeringController');

router.get('/ping', c.ping);

module.exports = router;
