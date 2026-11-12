const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');
const { pendingAdvisingReminder } = require('../services/advisingReminderService');

router.get('/', protect, authorize(ROLES.ADVISOR, ROLES.COORDINATOR), async (req, res) => {
  try {
    res.json(await pendingAdvisingReminder(req.user));
  } catch (error) {
    console.error('Advising reminder summary failed:', error.name);
    res.status(500).json({ message: 'Could not load advising deadlines' });
  }
});

module.exports = router;
