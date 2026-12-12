const router = require('express').Router();
const c = require('../controllers/offeringController');
const auth = require('../middleware/auth');
const ROLES = require('../constants/roles');
const adminOnly = [auth.protect, auth.authorize(ROLES.ADMINISTRATOR)];

router.get('/ping', c.ping);
router.post('/', adminOnly, c.createOffering);
router.get('/term/:termId', adminOnly, c.listOfferings);
// Term demand planner (Administrator): students who need each course against the seats offered.
// Must stay above '/:id'.
router.get('/demand/term/:termId', adminOnly, require('../controllers/demandPlanController').termDemand);
router.get('/:id', adminOnly, c.getOffering);

// Reqs 25, 26, 27 - Member 6: update, delete, publish / unpublish (Administrator only).
// Wrapped in { } so these names cannot clash with anything else in this file.
{
  const manage = require('../controllers/offeringManageController');
  router.get('/manage/term/:termId', adminOnly, manage.listForManagement);
  router.patch('/publication', adminOnly, manage.setPublication);
  router.post('/:id/slots', adminOnly, manage.addSlot);
  router.patch('/:id/slots/:slotId', adminOnly, manage.updateSlot);
  router.delete('/:id/slots/:slotId', adminOnly, manage.deleteSlot);
  router.patch('/:id', adminOnly, manage.updateOffering);
  router.delete('/:id', adminOnly, manage.deleteOffering);

  // Req 24: copy a previous term's offerings into a target term as drafts
  router.post('/duplicate', adminOnly, require('../controllers/offeringDuplicateController').duplicateOfferings);
}

module.exports = router;
