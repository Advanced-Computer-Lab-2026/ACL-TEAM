const router = require('express').Router();
const controller = require('../controllers/standardScheduleGroupController');
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');

router.get('/ping', controller.ping);
router.get('/', protect, authorize(ROLES.COORDINATOR), controller.listPublished);
router.put('/:groupId/students/:studentId', protect, authorize(ROLES.COORDINATOR), controller.assignStudent);

// Reqs 28, 29: create / update standard schedule templates (Coordinator only).
{
  const templates = require('../controllers/standardScheduleTemplateController');
  const coordinatorOnly = [protect, authorize(ROLES.COORDINATOR)];
  router.get('/templates/offerings', coordinatorOnly, templates.listTermOfferings);
  router.get('/templates', coordinatorOnly, templates.listTemplates);
  router.get('/templates/:id', coordinatorOnly, templates.getTemplate);
  router.post('/templates', coordinatorOnly, templates.createTemplate);
  router.put('/templates/:id', coordinatorOnly, templates.updateTemplate);
}

module.exports = router;
