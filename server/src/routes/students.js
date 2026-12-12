const router = require('express').Router();
const c = require('../controllers/studentController');
const {
  details,
  openDraftSchedule,
  assignBachelorProject,
  reviewDraftSchedule,
  updateScheduleLifecycle,
  decideExtraHours,
  decideGraduationOrExitExam,
  probationStatus,
  triggerProbationWarning,
  evaluateAllProbationWarnings,
} = require('../controllers/studentDetailsController');
const draftSchedule = require('../controllers/draftScheduleController');
const { protect, authorize } = require('../middleware/auth');
const ROLES = require('../constants/roles');

router.get('/', protect, authorize(ROLES.COORDINATOR, ROLES.ADMINISTRATOR), c.list);
router.get('/ping', c.ping);

// Reqs 32, 33 - must stay above '/:studentId'
router.get(
  '/me/registered-courses',
  protect,
  authorize(ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT),
  require('../controllers/registeredCoursesController').myRegisteredCourses
);

router.post(
  '/probation-warnings/evaluate',
  protect,
  authorize(ROLES.COORDINATOR, ROLES.ADMINISTRATOR),
  evaluateAllProbationWarnings
);

router.post('/:studentId/open-draft-schedule', protect, authorize(ROLES.ADVISOR, ROLES.COORDINATOR), openDraftSchedule);
// Reqs 63, 70, 71 - building the advising student's draft schedule
router.get('/:studentId/draft-schedule', protect, authorize(ROLES.ADVISOR, ROLES.COORDINATOR), draftSchedule.getDraftSchedule);
router.post('/:studentId/draft-schedule/ready', protect, authorize(ROLES.ADVISOR, ROLES.COORDINATOR), draftSchedule.markReadyForReview);
router.put('/:studentId/draft-schedule/mandatory-courses', protect, authorize(ROLES.ADVISOR, ROLES.COORDINATOR), draftSchedule.selectMandatoryCourses);
router.post('/:studentId/draft-schedule/courses', protect, authorize(ROLES.ADVISOR, ROLES.COORDINATOR), draftSchedule.addCourse);
// Reqs 72, 74 - remove a chosen course; save the incomplete draft to continue later
router.delete('/:studentId/draft-schedule/courses/:courseCode', protect, authorize(ROLES.ADVISOR, ROLES.COORDINATOR), draftSchedule.removeCourse);
// Reqs 76-78 - assign, change or remove lecture, tutorial and lab slots
router.put('/:studentId/draft-schedule/slots', protect, authorize(ROLES.ADVISOR, ROLES.COORDINATOR), draftSchedule.assignSlots);
// Smart draft builder: clash-free timetable options scored against the student's preferences
router.get('/:studentId/draft-schedule/suggestions', protect, authorize(ROLES.ADVISOR, ROLES.COORDINATOR), draftSchedule.suggestTimetables);
router.put('/:studentId/draft-schedule/save', protect, authorize(ROLES.ADVISOR, ROLES.COORDINATOR), draftSchedule.saveDraft);
router.post('/:studentId/bachelor-project', protect, authorize(ROLES.ADVISOR, ROLES.COORDINATOR), assignBachelorProject);
router.post('/:studentId/schedule-review', protect, authorize(ROLES.ADVISOR, ROLES.COORDINATOR), reviewDraftSchedule);
router.post('/:studentId/schedule-lifecycle', protect, authorize(ROLES.ADVISOR, ROLES.COORDINATOR), updateScheduleLifecycle);
router.post('/:studentId/extra-hours-decision', protect, authorize(ROLES.ADVISOR, ROLES.COORDINATOR), decideExtraHours);
router.post('/:studentId/graduation-decision', protect, authorize(ROLES.ADVISOR, ROLES.COORDINATOR), decideGraduationOrExitExam);
router.get('/:studentId/probation-status', protect, authorize(ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR), probationStatus);
router.post('/:studentId/probation-warning', protect, authorize(ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR), triggerProbationWarning);

// Req 9 - keep this LAST, because '/:studentId' matches anything
router.get('/:studentId', protect, authorize(ROLES.COORDINATOR, ROLES.ADMINISTRATOR), details);

module.exports = router;
