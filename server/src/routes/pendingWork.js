const router = require('express').Router();
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');
const { getPendingWork, getWorkflowStatusReport } = require('../services/pendingWorkService');

router.get('/', protect, authorize(ROLES.COORDINATOR), async (_req, res) => {
  try { res.json(await getPendingWork()); }
  catch (error) {
    console.error('Pending work failed:', error.name);
    res.status(500).json({ message: 'Could not load pending work. Try refreshing the dashboard.' });
  }
});

// System-wide report of student counts per workflow status, filterable by semester and student type.
router.get('/workflow-report', protect, authorize(ROLES.COORDINATOR, ROLES.ADMINISTRATOR), async (req, res) => {
  try {
    const rawSemester = typeof req.query.semester === 'string' ? req.query.semester.trim() : '';
    const studentType = typeof req.query.studentType === 'string' ? req.query.studentType.trim() : '';
    let semester = null;
    if (rawSemester) {
      semester = Number(rawSemester);
      if (!Number.isInteger(semester) || semester < 1 || semester > 10) {
        return res.status(400).json({ message: 'Semester must be a whole number from 1 to 10' });
      }
    }
    if (studentType && ![ROLES.ADVISING_STUDENT, ROLES.NORMAL_STUDENT].includes(studentType)) {
      return res.status(400).json({ message: 'Student type must be Advising Student or Normal Student' });
    }
    return res.json(await getWorkflowStatusReport({ semester, studentType }));
  } catch (error) {
    console.error('Workflow status report failed:', error.message);
    return res.status(500).json({ message: 'Could not load the workflow status report.' });
  }
});

module.exports = router;
