const Course = require('../models/Course');
const { validateCourseCsv } = require('../utils/courseCsv');

// GET /api/courses
exports.listCourses = async (_req, res, next) => {
  try {
    const courses = await Course.find({}, '-__v').sort({ code: 1 }).lean();
    res.json(courses);
  } catch (err) {
    console.error('COURSE ERROR:', err);
    next(err);
  }
};

// POST /api/courses/import   body: { csv: "<file text>" }
// Validates the whole file again on the server. If ANY row is invalid nothing is written.
// Otherwise every row is upserted by course code (new -> created, existing -> updated).
exports.importCourses = async (req, res, next) => {
  try {
    const csv = req.body && req.body.csv;
    if (typeof csv !== 'string' || csv.trim() === '') {
      return res.status(400).json({ message: 'Send the CSV text in the "csv" field.' });
    }

    const existing = await Course.find({}, 'code').lean();
    const result = validateCourseCsv(csv, existing.map((c) => c.code));

    if (result.fileErrors.length > 0 || result.rowErrors.length > 0) {
      return res.status(422).json({
        message: 'The file is not valid. No courses were imported.',
        fileErrors: result.fileErrors,
        rowErrors: result.rowErrors,
      });
    }

    const ops = result.courses.map((c) => {
      const set = {
        name: c.name,
        creditHours: c.creditHours,
        type: c.type,
        majors: c.majors,
        recommendedSemester: c.recommendedSemester,
        offeringSeason: c.offeringSeason,
        prerequisites: c.prerequisites,
      };
      const setOnInsert = { code: c.code, faculty: 'MET' };

      if (result.hasHours) {
        set.lectureHours = c.lectureHours;
        set.tutorialHours = c.tutorialHours;
        set.labHours = c.labHours;
        set.totalHours = c.totalHours;
      } else {
        // File has no hours columns: leave existing hours alone, start new courses at 0.
        Object.assign(setOnInsert, { lectureHours: 0, tutorialHours: 0, labHours: 0, totalHours: 0 });
      }

      return {
        updateOne: {
          filter: { code: c.code },
          update: { $set: set, $setOnInsert: setOnInsert },
          upsert: true,
        },
      };
    });

    const bulk = await Course.bulkWrite(ops, { ordered: true });
    res.json({
      total: result.courses.length,
      created: bulk.upsertedCount,
      updated: bulk.matchedCount,
    });
  } catch (err) {
    console.error('COURSE ERROR:', err);
    next(err);
  }
};
