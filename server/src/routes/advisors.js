const router = require('express').Router();
const c = require('../controllers/advisorController');

router.get('/ping', c.ping);

// Req 11, 12: Coordinator adds or removes advisors from the advising system by GUC email
const advisingSystem = require('../controllers/advisingSystemController');
const auth = require('../middleware/auth');
const coordinatorOnly = [auth.protect, auth.authorize(require('../constants/roles').COORDINATOR)];
router.get('/', coordinatorOnly, advisingSystem.listAdvisors);
router.get('/lookup/:email', coordinatorOnly, advisingSystem.lookupAdvisor);
router.post('/', coordinatorOnly, advisingSystem.addAdvisor);
router.delete('/:email', coordinatorOnly, advisingSystem.removeAdvisor);

module.exports = router;
