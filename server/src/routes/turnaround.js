const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');
const { getTurnaroundReport, escalateOverdue } = require('../services/turnaroundService');

// Request turnaround tracker with auto-escalation.
// GET  /api/turnaround           - waiting time per request type and step, and overdue requests
// POST /api/turnaround/escalate  - run the hourly overdue check now (Coordinator)
router.get('/', protect, authorize(ROLES.COORDINATOR, ROLES.ADMINISTRATOR), async (_req, res) => {
  try { res.json(await getTurnaroundReport()); }
  catch (error) {
    console.error('Turnaround tracker failed:', error.message);
    res.status(500).json({ message: 'Could not load the turnaround tracker.' });
  }
});

router.post('/escalate', protect, authorize(ROLES.COORDINATOR), async (_req, res) => {
  try {
    const result = await escalateOverdue();
    const message = result.escalated
      ? `${result.escalated} overdue request${result.escalated === 1 ? ' was' : 's were'} escalated.`
      : result.overdue ? 'Every overdue request has already been escalated.' : 'No request is past its target time.';
    res.json({ message, ...result, report: await getTurnaroundReport() });
  } catch (error) {
    console.error('Turnaround escalation failed:', error.message);
    res.status(500).json({ message: 'Could not check for overdue requests.' });
  }
});

module.exports = router;
