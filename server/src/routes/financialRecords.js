const router = require('express').Router();
const c = require('../controllers/financialRecordController');
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');

// Reqs 98-102, 127 - Member 6: extra-hours financial records for Coordinators and Administrators
const staff = [protect, authorize(ROLES.COORDINATOR, ROLES.ADMINISTRATOR)];

router.get('/ping', c.ping);
router.get('/', staff, c.list);
// Req 97 - Member 4: an Advising Student's own extra-hours payments and deferred charges
router.get('/mine', protect, authorize(ROLES.ADVISING_STUDENT), c.mine);

// Reqs 101, 102, 127 - Member 6. Fixed paths come before '/:id'.
const reversal = require('../controllers/financialReversalController');
router.get('/export', staff, c.exportCsv);
router.post('/reversal-requests/:requestId/reject', staff, reversal.rejectReversalRequest);
router.get('/:id', staff, c.details);
router.post('/:id/reverse', staff, reversal.reverseRecord);

module.exports = router;
