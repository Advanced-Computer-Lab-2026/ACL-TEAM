const router = require('express').Router();
const c = require('../controllers/advisorStudentController');

router.get('/ping', c.ping);

module.exports = router;
