const CourseRegistration = require('../models/CourseRegistration');

const SLOT_KEYS = { Lecture: 'lecture', Tutorial: 'tutorial', Lab: 'lab' };

// Reqs 32, 33 - registered courses, credit hours, and lecture/tutorial/lab details
exports.myRegisteredCourses = async (req, res) => {
  try {
    const registrations = await CourseRegistration.find({ student: req.user._id, status: 'registered' })
      .populate({ path: 'offering', populate: { path: 'course' } })
      .populate('term', 'academicYear name')
      .lean();

    const courses = [];
    for (const reg of registrations) {
      const offering = reg.offering;
      if (!offering || !offering.course) continue;
      const assigned = new Set((reg.assignedSlots || []).map(String));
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
    return res.json({ courses, totalRegisteredCreditHours });
  } catch (err) {
    console.error('Could not load registered courses:', err.message);
    return res.status(500).json({ message: 'Could not load registered courses' });
  }
};
