const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');
const { getPendingWork } = require('../services/pendingWorkService');

router.get('/', protect, authorize(ROLES.COORDINATOR), async (_req, res) => {
  try { res.json(await getPendingWork()); }
  catch (error) {
    console.error('Pending work failed:', error.name);
    res.status(500).json({ message: 'Could not load pending work. Try refreshing the dashboard.' });
  }
});
module.exports = router;
