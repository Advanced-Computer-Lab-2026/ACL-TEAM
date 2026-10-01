const router = require('express').Router();
const c = require('../controllers/authController');

router.post('/login', c.login);
router.get('/ping', c.ping);

module.exports = router;
