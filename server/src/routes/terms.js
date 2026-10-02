const router = require('express').Router();
const c = require('../controllers/termController');
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');

router.get('/ping', c.ping);
router.get('/', protect, c.listTerms);
router.get('/:id', protect, c.getTerm);
router.post('/', protect, authorize(ROLES.ADMINISTRATOR), c.createTerm);
router.put('/:id', protect, authorize(ROLES.ADMINISTRATOR), c.updateTerm);

module.exports = router;
