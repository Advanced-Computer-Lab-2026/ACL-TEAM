const router = require('express').Router();
const c = require('../controllers/financialRecordController');
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');

// Reqs 98-100 - Member 6: extra-hours financial records for Coordinators and Administrators
const staff = [protect, authorize(ROLES.COORDINATOR, ROLES.ADMINISTRATOR)];

router.get('/ping', c.ping);
router.get('/', staff, c.list);

module.exports = router;
