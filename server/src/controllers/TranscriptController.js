const User = require('../models/User');
const Term = require('../models/Term');
const CourseResult = require('../models/CourseResult');
const ROLES = require('../constants/roles');

// Transcript: results per academic year, grouped by Winter / Spring / Summer, with first and
// second makeup results where they exist.
// Access rules (enforced here, not only in the page):
//   - an Advising Student can only ever see their own transcript
//   - an Advisor or Coordinator names an advising student (database id, student ID or email)
//   - everyone else is refused

const OBJECT_ID = /^[a-f0-9]{24}$/i;
const ACADEMIC_YEAR = /^\d{4}\/\d{4}$/;
const SEASONS = ['Winter', 'Spring', 'Summer'];
const STUDENT_FIELDS = 'fullName studentId major role';

const findByKey = (key) => {
  if (OBJECT_ID.test(key)) return User.findById(key);
  if (key.includes('@')) return User.findOne({ email: key.toLowerCase() });
  return User.findOne({ studentId: key });
};

const toStudent = (s) => ({ id: s._id, fullName: s.fullName, studentId: s.studentId, major: s.major });
// Shared by the JSON endpoint and the PDF download.
async function loadTerms(studentId, year) {
  const terms = await Term.find({ academicYear: year }).select('name academicYear').lean();
  const results = await CourseResult.find({ student: studentId, term: { $in: terms.map((t) => t._id) } })
    .populate('course', 'code name creditHours')
    .lean();

  return terms
    .filter((t) => results.some((r) => String(r.term) === String(t._id)))
    .sort((a, b) => SEASONS.indexOf(a.name) - SEASONS.indexOf(b.name))
    .map((t) => ({
      id: t._id,
      name: t.name,
      courses: results
        .filter((r) => String(r.term) === String(t._id) && r.course)
        .map((r) => ({
          code: r.course.code,
          name: r.course.name,
          creditHours: r.course.creditHours,
          grade: r.grade,
          firstMakeupGrade: r.firstMakeupGrade || null,
          secondMakeupGrade: r.secondMakeupGrade || null,
        }))
        .sort((a, b) => a.code.localeCompare(b.code)),
    }));
}

const readYear = (req) =>
  typeof req.query.academicYear === 'string' ? req.query.academicYear.trim() : '';

// GET /api/transcripts?academicYear=2025/2026&student=<id|studentId|email>
exports.transcript = async (req, res) => {
  const year = readYear(req);
  if (!ACADEMIC_YEAR.test(year)) {
    return res.status(400).json({ message: 'Choose an academic year such as 2025/2026' });
  }

  try {
    const student = await resolveStudent(req, res);
    if (!student) return;

    const terms = await loadTerms(student._id, year);
    if (terms.length === 0) {
      return res.status(404).json({ message: `No transcript results for ${year}` });
    }

    res.json({ student: toStudent(student), academicYear: year, terms });
  } catch (err) {
    console.error('Could not load the transcript:', err.message);
    res.status(500).json({ message: 'Could not load the transcript' });
  }
};

// GET /api/transcripts/pdf?academicYear=2025/2026&student=<id|studentId|email>
// Same access rules as the page (resolveStudent), returned as a PDF file.
exports.pdf = async (req, res) => {
  const year = readYear(req);
  if (!ACADEMIC_YEAR.test(year)) {
    return res.status(400).json({ message: 'Choose an academic year such as 2025/2026' });
  }

  try {
    const student = await resolveStudent(req, res);
    if (!student) return;

    const terms = await loadTerms(student._id, year);
    if (terms.length === 0) {
      return res.status(404).json({ message: `No transcript results for ${year}` });
    }

    const PDFDocument = require('pdfkit');
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const fileName = `transcript-${student.studentId || 'student'}-${year.replace('/', '-')}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    doc.pipe(res);

    const COLS = [
      { header: 'Code', width: 70 },
      { header: 'Course', width: 185 },
      { header: 'Credit hours', width: 60 },
      { header: 'Grade', width: 60 },
      { header: 'First makeup', width: 70 },
      { header: 'Second makeup', width: 70 },
    ];
    const LEFT = 40;
    const ROW = 20;

    const drawRow = (values, y, bold) => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
      let x = LEFT;
      values.forEach((v, i) => {
        doc.text(String(v ?? '—'), x + 2, y + 5, { width: COLS[i].width - 4, height: ROW, lineBreak: false, ellipsis: true });
        x += COLS[i].width;
      });
      doc.moveTo(LEFT, y + ROW).lineTo(LEFT + 515, y + ROW).strokeColor('#cccccc').lineWidth(0.5).stroke();
    };

    doc.font('Helvetica-Bold').fontSize(18).text('Academic Transcript', { align: 'left' });
    doc.moveDown(0.5).font('Helvetica').fontSize(11);
    doc.text(`Student: ${student.fullName}`);
    doc.text(`Student ID: ${student.studentId || '—'}`);
    doc.text(`Major: ${student.major || '—'}`);
    doc.text(`Academic year: ${year}`);
    doc.moveDown();

    terms.forEach((term) => {
      if (doc.y > 700) doc.addPage();
      doc.font('Helvetica-Bold').fontSize(13).text(term.name, LEFT, doc.y);
      let y = doc.y + 6;
      drawRow(COLS.map((c) => c.header), y, true);
      y += ROW;

      term.courses.forEach((c) => {
        if (y > 770) {
          doc.addPage();
          y = doc.page.margins.top;
          drawRow(COLS.map((col) => col.header), y, true);
          y += ROW;
        }
        drawRow([c.code, c.name, c.creditHours, c.grade, c.firstMakeupGrade, c.secondMakeupGrade], y, false);
        y += ROW;
      });

      doc.y = y + 16;
      doc.x = LEFT;
    });

    doc.end();
  } catch (err) {
    console.error('Could not create the transcript PDF:', err.message);
    if (!res.headersSent) res.status(500).json({ message: 'Could not create the PDF' });
  }
};
// Returns the student whose transcript may be shown, or null after sending the error response.
async function resolveStudent(req, res) {
  const role = req.user && req.user.role;
  const key = typeof req.query.student === 'string' ? req.query.student.trim() : '';

  if (role === ROLES.ADVISING_STUDENT) {
    if (key) {
      const target = await findByKey(key).select('_id').lean();
      if (!target || String(target._id) !== String(req.user._id)) {
        res.status(403).json({ message: 'You can only view your own transcript' });
        return null;
      }
    }
    return User.findById(req.user._id).select(STUDENT_FIELDS).lean();
  }

  if (role === ROLES.ADVISOR || role === ROLES.COORDINATOR) {
    if (!key) {
      res.status(400).json({ message: 'Enter a student ID or email' });
      return null;
    }
    const student = await findByKey(key).select(STUDENT_FIELDS).lean();
    if (!student || student.role !== ROLES.ADVISING_STUDENT) {
      res.status(404).json({ message: 'No advising student matches that ID or email' });
      return null;
    }
    return student;
  }

  res.status(403).json({ message: 'You are not allowed to view transcripts' });
  return null;
}

// GET /api/transcripts/years?student=<id|studentId|email>
// The academic years this student attended (years that have at least one result), newest first.
exports.years = async (req, res) => {
  try {
    const student = await resolveStudent(req, res);
    if (!student) return;

    const termIds = await CourseResult.distinct('term', { student: student._id });
    const terms = await Term.find({ _id: { $in: termIds } }).select('academicYear').lean();
    const years = [...new Set(terms.map((t) => t.academicYear))].sort().reverse();

    res.json({ student: toStudent(student), years });
  } catch (err) {
    console.error('Could not load the attended academic years:', err.message);
    res.status(500).json({ message: 'Could not load the academic years' });
  }
};

// GET /api/transcripts?academicYear=2025/2026&student=<id|studentId|email>
exports.transcript = async (req, res) => {
  const year = typeof req.query.academicYear === 'string' ? req.query.academicYear.trim() : '';
  if (!ACADEMIC_YEAR.test(year)) {
    return res.status(400).json({ message: 'Choose an academic year such as 2025/2026' });
  }

  try {
    const student = await resolveStudent(req, res);
    if (!student) return;

    const terms = await Term.find({ academicYear: year }).select('name academicYear').lean();
    const results = await CourseResult.find({ student: student._id, term: { $in: terms.map((t) => t._id) } })
      .populate('course', 'code name creditHours')
      .lean();

    if (results.length === 0) {
      return res.status(404).json({ message: `No transcript results for ${year}` });
    }

    const termsWithResults = terms
      .filter((t) => results.some((r) => String(r.term) === String(t._id)))
      .sort((a, b) => SEASONS.indexOf(a.name) - SEASONS.indexOf(b.name))
      .map((t) => ({
        id: t._id,
        name: t.name,
        courses: results
          .filter((r) => String(r.term) === String(t._id) && r.course)
          .map((r) => ({
            code: r.course.code,
            name: r.course.name,
            creditHours: r.course.creditHours,
            grade: r.grade,
            firstMakeupGrade: r.firstMakeupGrade || null,
            secondMakeupGrade: r.secondMakeupGrade || null,
          }))
          .sort((a, b) => a.code.localeCompare(b.code)),
      }));

    res.json({ student: toStudent(student), academicYear: year, terms: termsWithResults });
  } catch (err) {
    console.error('Could not load the transcript:', err.message);
    res.status(500).json({ message: 'Could not load the transcript' });
  }
};