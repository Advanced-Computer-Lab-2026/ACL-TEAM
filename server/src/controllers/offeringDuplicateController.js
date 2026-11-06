const CourseOffering = require('../models/CourseOffering');
const Term = require('../models/Term');

// Req 24 - Member 6 (Administrator): duplicate course offerings from a previous Winter,
// Spring or Summer term into an existing target term.
// Copies course, instructors, eligible groups and the lecture/tutorial/lab group structure
// (day, times, room, maximum capacity). Never copies students, assigned counts, publication
// status, requests or history: every copy is an unpublished draft with full remaining capacity.
// Courses already offered in the target term are skipped, never overwritten.

const SEASONS = ['Winter', 'Spring', 'Summer'];
const SLOT_FIELDS = ['type', 'groupNumber', 'day', 'startTime', 'endTime', 'room', 'maxCapacity'];

const toMinutes = (time) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};
const overlaps = (a, b) =>
  a.day === b.day && toMinutes(a.startTime) < toMinutes(b.endTime) && toMinutes(b.startTime) < toMinutes(a.endTime);
const slotLabel = (code, s) => `${code} ${s.type} ${s.groupNumber} (${s.day} ${s.startTime}-${s.endTime}, ${s.room})`;

// Flags room and instructor clashes of each copy against everything else in the target term
// (existing offerings and the other copies). Returns { [code]: [clash, ...] }.
const findClashes = (copies, existing) => {
  const all = [...existing, ...copies];
  const result = {};
  for (const copy of copies) {
    const clashes = new Set();
    for (const slot of copy.slots) {
      for (const other of all) {
        if (other === copy) continue;
        for (const os of other.slots) {
          if (!overlaps(slot, os)) continue;
          if (os.room === slot.room) clashes.add(`Room ${slot.room}: ${slotLabel(copy.code, slot)} overlaps ${slotLabel(other.code, os)}`);
          const shared = copy.instructors.filter((i) => other.instructors.includes(i));
          if (slot.type === 'Lecture' && os.type === 'Lecture' && shared.length) {
            clashes.add(`${shared.join(', ')}: ${slotLabel(copy.code, slot)} overlaps ${slotLabel(other.code, os)}`);
          }
        }
      }
    }
    result[copy.code] = [...clashes];
  }
  return result;
};

// POST /api/offerings/duplicate
// body: { sourceAcademicYear: "2025/2026", sourceSeason: "Winter", targetTerm: <termId>, dryRun?: true }
// dryRun returns the same report without creating anything, so the admin can review first.
exports.duplicateOfferings = async (req, res) => {
  try {
    const { sourceAcademicYear, sourceSeason, targetTerm, dryRun = false } = req.body;
    const errors = {};
    if (typeof sourceAcademicYear !== 'string' || !/^\d{4}\/\d{4}$/.test(sourceAcademicYear)) {
      errors.sourceAcademicYear = 'Choose the academic year to copy from';
    }
    if (!SEASONS.includes(sourceSeason)) errors.sourceSeason = 'Choose Winter, Spring or Summer';
    const target = typeof targetTerm === 'string' && /^[a-f\d]{24}$/i.test(targetTerm) ? await Term.findById(targetTerm) : null;
    if (!target) errors.targetTerm = 'Choose an existing target term';
    if (Object.keys(errors).length) return res.status(400).json({ message: 'Please fix the highlighted fields', errors });

    const source = await Term.findOne({ academicYear: sourceAcademicYear, name: sourceSeason });
    if (!source) {
      return res.status(404).json({
        message: `There is no ${sourceSeason} ${sourceAcademicYear} term to copy from`,
        errors: { sourceSeason: 'This term does not exist' },
      });
    }
    if (String(source._id) === String(target._id)) {
      return res.status(400).json({ message: 'The source and target terms must be different', errors: { targetTerm: 'Choose a different term' } });
    }
    if (source.termStart >= target.termStart) {
      return res.status(400).json({
        message: `${sourceSeason} ${sourceAcademicYear} is not before ${target.name} ${target.academicYear}. Copy from a previous term.`,
        errors: { sourceSeason: 'Choose a term that comes before the target term' },
      });
    }

    const [sourceOfferings, targetOfferings] = await Promise.all([
      CourseOffering.find({ term: source._id }).populate('course', 'code name offeringSeason'),
      CourseOffering.find({ term: target._id }).populate('course', 'code'),
    ]);
    if (!sourceOfferings.length) {
      return res.status(400).json({ message: `${sourceSeason} ${sourceAcademicYear} has no course offerings to copy` });
    }

    const alreadyOffered = new Set(targetOfferings.map((o) => String(o.course._id)));
    const skipped = [];
    const plans = [];
    for (const o of sourceOfferings.sort((a, b) => a.course.code.localeCompare(b.course.code))) {
      if (alreadyOffered.has(String(o.course._id))) {
        skipped.push({ code: o.course.code, name: o.course.name, reason: `is already offered in ${target.name} ${target.academicYear}` });
        continue;
      }
      plans.push({
        code: o.course.code,
        name: o.course.name,
        course: o.course._id,
        instructors: [...o.instructors],
        eligibleGroups: o.eligibleGroups.map((g) => ({ major: g.major, semester: g.semester })),
        slots: o.slots.map((s) => Object.fromEntries(SLOT_FIELDS.map((f) => [f, s[f]]))),
        warnings: (o.course.offeringSeason || []).length && !o.course.offeringSeason.includes(target.name)
          ? [`The catalogue does not list ${o.course.code} as offered in ${target.name}`]
          : [],
      });
    }

    let created = plans;
    if (!dryRun && plans.length) {
      const docs = plans.map((p) => ({
        course: p.course, term: target._id, instructors: p.instructors, eligibleGroups: p.eligibleGroups,
        published: false, slots: p.slots, // assignedCount defaults to 0, so remaining capacity = maximum capacity
      }));
      const inserted = [];
      try {
        inserted.push(...(await CourseOffering.insertMany(docs, { ordered: false })));
      } catch (err) {
        // Another admin created some of these meanwhile: the unique course+term index keeps
        // theirs, and ours are reported as skipped instead of overwriting.
        if (err.code !== 11000 && !err.writeErrors) throw err;
        inserted.push(...(err.insertedDocs || []));
      }
      const insertedCourses = new Map(inserted.map((d) => [String(d.course), d._id]));
      created = [];
      for (const p of plans) {
        if (insertedCourses.has(String(p.course))) created.push({ ...p, id: insertedCourses.get(String(p.course)) });
        else skipped.push({ code: p.code, name: p.name, reason: `was added to ${target.name} ${target.academicYear} meanwhile` });
      }
    }

    const existing = targetOfferings.map((o) => ({ code: o.course.code, instructors: o.instructors, slots: o.slots }));
    const clashes = findClashes(created, existing);
    const report = created.map(({ id, code, name, slots, warnings }) => ({
      id, code, name, slots: slots.length, clashes: clashes[code], warnings,
    }));
    const flagged = report.filter((r) => r.clashes.length || r.warnings.length).length;

    const from = `${sourceSeason} ${sourceAcademicYear}`;
    const to = `${target.name} ${target.academicYear}`;
    res.status(dryRun || !report.length ? 200 : 201).json({
      message: dryRun
        ? `${report.length} offering(s) from ${from} can be copied to ${to}`
        : report.length
          ? `Copied ${report.length} offering(s) from ${from} to ${to} as unpublished drafts`
          : `Nothing was copied from ${from}`,
      dryRun: Boolean(dryRun),
      source: { id: source._id, label: from },
      target: { id: target._id, label: to },
      created: report,
      skipped,
      flagged,
    });
  } catch (err) {
    res.status(500).json({ message: 'Could not duplicate the course offerings' });
  }
};
