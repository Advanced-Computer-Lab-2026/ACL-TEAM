const mongoose = require('mongoose');
const User = require('../models/User');
const Course = require('../models/Course');
const Term = require('../models/Term');
const CourseOffering = require('../models/CourseOffering');
const CourseRegistration = require('../models/CourseRegistration');
const AdvisingScheduleDraft = require('../models/AdvisingScheduleDraft');
const ROLES = require('../constants/roles');
const { pickAdvisingTerm } = require('../utils/draftScheduleRules');
const { buildTermDemand } = require('../utils/termDemand');

// Term demand planner (Administrator).
// GET /api/offerings/demand/term/:termId
// For every course of the term: the students who need it (already placed, repeating a failed or
// unattended course, or due by their semester) against the seats its offering provides, and the
// half-empty groups that could be merged. Read-only: groups are added through POST /:id/slots.
exports.termDemand = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.termId)) return res.status(400).json({ message: 'Choose an academic term' });
    const terms = await Term.find().select('name academicYear termStart termEnd advisingDeadline').lean();
    const term = terms.find((item) => String(item._id) === String(req.params.termId));
    if (!term) return res.status(404).json({ message: 'Academic term not found' });

    const students = await User.find({
      role: { $in: [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT] },
      isActive: { $ne: false },
      enrollmentStatus: { $ne: 'inactive' },
    }).select('_id faculty major currentSemester').lean();
    const studentIds = students.map((student) => student._id);

    const [courses, offerings, registrations, drafts] = await Promise.all([
      Course.find()
        .select('code name type faculty majors creditHours lectureHours tutorialHours labHours recommendedSemester recommendedSemesterByMajor offeringSeason prerequisites')
        .lean(),
      CourseOffering.find({ term: term._id }).select('course published slots').lean(),
      CourseRegistration.find({ student: { $in: studentIds } })
        .select('student offering term status academicResult')
        .populate({ path: 'offering', select: 'course', populate: { path: 'course', select: 'code' } })
        .populate('term', 'termStart')
        .lean(),
      AdvisingScheduleDraft.find({ student: { $in: studentIds }, term: term._id, status: { $ne: 'Processed' } })
        .select('student term status courses.courseCode')
        .lean(),
    ]);

    const result = buildTermDemand({
      term, referenceTerm: pickAdvisingTerm(terms), courses, offerings, students, registrations, drafts,
    });
    return res.json({
      generatedAt: new Date(),
      term: { id: term._id, name: term.name, academicYear: term.academicYear },
      ...result,
    });
  } catch (err) {
    console.error('Term demand planner failed:', err.message);
    return res.status(500).json({ message: 'Could not load the term demand planner' });
  }
};
