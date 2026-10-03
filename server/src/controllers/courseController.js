const mongoose = require('mongoose');
const Course = require('../models/Course');
const { validateCourseCsv } = require('../utils/courseCsv'); // path where you placed the server courseCsv.js

// GET /api/courses/ping
// NOTE: if your existing courseController.js has its own ping, keep yours instead of this one.
exports.ping = (_req, res) => {
  res.json({ ok: true });
};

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

// DELETE /api/courses/:id
// Refuses to delete a course that other courses list as a prerequisite, so the
// catalogue never points at a course that no longer exists.
exports.deleteCourse = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: 'Invalid course id.' });
    }

    const course = await Course.findById(id).lean();
    if (!course) {
      return res.status(404).json({ message: 'Course not found. It may already be deleted.' });
    }

    const dependents = await Course.find({ prerequisites: course.code }, 'code').sort({ code: 1 }).lean();
    if (dependents.length > 0) {
      const list = dependents.map((d) => d.code).join(', ');
      return res.status(409).json({
        message: `Cannot delete ${course.code}. It is a prerequisite of ${list}. Remove it from those courses first.`,
      });
    }

    // TODO: if other collections reference courses (student plans, advising records),
    // check them here too before deleting.
    await Course.deleteOne({ _id: id });
    res.json({ deleted: course.code });
  } catch (err) {
    console.error('COURSE ERROR:', err);
    next(err);
  }
};