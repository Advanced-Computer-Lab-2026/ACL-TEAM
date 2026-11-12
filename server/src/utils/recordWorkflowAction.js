const WorkflowAction = require('../models/WorkflowAction');

// Called by validated business commands, never from client-provided status text.
module.exports = (req, student, kind, state, details = {}) => WorkflowAction.create({
  ...details, student: student._id, actor: req.user._id, kind, state,
});
