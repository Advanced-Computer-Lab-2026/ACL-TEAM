const CourseRegistration = require('../models/CourseRegistration');
const Term = require('../models/Term');

const SLOT_KEYS = { Lecture: 'lecture', Tutorial: 'tutorial', Lab: 'lab' };

// Reqs 32, 33 - registered courses, credit hours, and lecture/tutorial/lab details
exports.myRegisteredCourses = async (req, res) => {
  try {
    const now = new Date();
    // Match the weekly schedule's active term, including date-only term end dates.
    const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const term = await Term.findOne({
      termStart: { $lte: now },
      $or: [{ termEnd: { $gte: now } }, { termEnd: today }],
    }).sort({ termStart: -1 }).lean();

    if (!term) return res.json({ term: null, courses: [], totalRegisteredCreditHours: 0 });
    const draft = req.user.role === 'Advising Student'
      ? await require('../models/AdvisingScheduleDraft').findOne({ student: req.user._id, term: term._id }).select('status').lean() : null;
    const hideSessions = draft && !['Processed', 'Ready for Student Review'].includes(draft.status);

    const registrations = await CourseRegistration.find({
      student: req.user._id,
      term: term._id,
      status: 'registered',
      // Equality to null includes legacy records with no academicResult field.
      academicResult: null,
    })
      .populate({ path: 'offering', populate: { path: 'course' } })
      .populate('term', 'academicYear name')
      .lean();

    const courses = [];
    for (const reg of registrations) {
      const offering = reg.offering;
      if (!offering?.course || String(offering.term) !== String(term._id)) continue;
      const assigned = new Set(hideSessions ? [] : (reg.assignedSlots || []).map(String));
      const schedule = { lecture: [], tutorial: [], lab: [] };
      for (const slot of offering.slots || []) {
        if (!assigned.has(String(slot._id)) || !SLOT_KEYS[slot.type]) continue;
        schedule[SLOT_KEYS[slot.type]].push({
          groupNumber: slot.groupNumber,
          day: slot.day,
          startTime: slot.startTime,
          endTime: slot.endTime,
          room: slot.room,
          instructors: offering.instructors || [],
        });
      }
      courses.push({
        registrationId: reg._id,
        offeringId: offering._id,
        code: offering.course.code,
        name: offering.course.name,
        creditHours: offering.course.creditHours,
        term: reg.term ? { academicYear: reg.term.academicYear, name: reg.term.name } : null,
        instructors: offering.instructors || [],
        schedule,
      });
    }

    courses.sort((a, b) => a.code.localeCompare(b.code));
    const totalRegisteredCreditHours = courses.reduce((sum, c) => sum + (c.creditHours || 0), 0);
    return res.json({
      term: { id: term._id, name: term.name, academicYear: term.academicYear },
      courses,
      totalRegisteredCreditHours,
    });
  } catch (err) {
    console.error('Could not load registered courses:', err.message);
    return res.status(500).json({ message: 'Could not load registered courses' });
  }
};
