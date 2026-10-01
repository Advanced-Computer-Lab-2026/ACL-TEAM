const router = require('express').Router();
const c = require('../controllers/walletController');

router.get('/ping', c.ping);

module.exports = router;
