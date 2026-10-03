const router = require('express').Router();
const c = require('../controllers/studentController');
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');

router.get('/', protect, authorize(ROLES.COORDINATOR, ROLES.ADMINISTRATOR), c.list);
router.get('/ping', c.ping);

module.exports = router;
