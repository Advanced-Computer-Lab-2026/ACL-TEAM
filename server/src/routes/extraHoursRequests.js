const router = require('express').Router();
const c = require('../controllers/extraHoursRequestController');
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');

// Reqs 83-87, 95 - Member 4: extra-hours requests
router.get('/ping', c.ping);
// Req 83 - the Advisor loads the request form for one of their students, then submits it
router.get('/options/:studentId', protect, authorize(ROLES.ADVISOR), c.options);
router.post('/', protect, authorize(ROLES.ADVISOR), c.create);
// Reqs 84-86 - the Coordinator lists every request (searchable by student ID, filterable by
// Advisor, decision, settlement option and status) and opens one.
// Req 95 - Advisors see the requests they made and students the requests made for them,
// each with its status and decision history.
const viewers = [protect, authorize(ROLES.COORDINATOR, ROLES.ADVISOR, ROLES.ADVISING_STUDENT)];
router.get('/', viewers, c.list);
router.get('/:id', viewers, c.get);
// Req 87 - the Coordinator approves or rejects a pending request with a response note
router.post('/:id/decision', protect, authorize(ROLES.COORDINATOR), c.decide);
// Req 96 - the requesting Advisor withdraws a request before the Coordinator decides it
router.post('/:id/withdraw', protect, authorize(ROLES.ADVISOR), c.withdraw);

module.exports = router;
