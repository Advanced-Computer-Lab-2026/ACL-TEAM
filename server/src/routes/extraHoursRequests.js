const router = require('express').Router();
const c = require('../controllers/extraHoursRequestController');
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');

// Reqs 83-85 - Member 4: extra-hours requests
router.get('/ping', c.ping);
// Req 83 - the Advisor loads the request form for one of their students, then submits it
router.get('/options/:studentId', protect, authorize(ROLES.ADVISOR), c.options);
router.post('/', protect, authorize(ROLES.ADVISOR), c.create);
// Reqs 84-86 - the Coordinator lists every request (searchable by student ID, filterable by
// Advisor, decision, settlement option and status) and opens one.
// Advisors see only the requests they made.
router.get('/', protect, authorize(ROLES.COORDINATOR, ROLES.ADVISOR), c.list);
router.get('/:id', protect, authorize(ROLES.COORDINATOR, ROLES.ADVISOR), c.get);
// Req 87 - the Coordinator approves or rejects a pending request with a response note
router.post('/:id/decision', protect, authorize(ROLES.COORDINATOR), c.decide);

module.exports = router;
