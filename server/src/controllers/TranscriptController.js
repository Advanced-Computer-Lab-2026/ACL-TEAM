const User = require('../models/User');
const Term = require('../models/Term');
const CourseRegistration = require('../models/CourseRegistration');
require('../models/CourseOffering');
require('../models/Course');

const ROLES = require('../constants/roles');
const { isStudentRole, numericGrade } = require('../constants/grading');

// Transcript: completed results and enrolled courses per academic year, grouped by
// Winter / Spring / Summer, with first and second makeup results where they exist.
// Access rules (enforced here, not only in the page):
//   - a student can only ever see their own transcript
//   - an Advisor or Coordinator names a student (database id, student ID or email)
//   - everyone else is refused

const OBJECT_ID = /^[a-f0-9]{24}$/i;
const ACADEMIC_YEAR = /^\d{4}\/\d{4}$/;
const SEASONS = ['Winter', 'Spring', 'Summer'];
const STUDENT_FIELDS = 'fullName studentId major role';
const RESULTS = ['passed', 'failed', 'unattended'];
const RESULT_LABELS = { passed: 'Passed', failed: 'Failed', unattended: 'Unattended', in_progress: 'In progress' };

const findByKey = (key) => {
  if (OBJECT_ID.test(key)) return User.findById(key);
  if (key.includes('@')) return User.findOne({ email: key.toLowerCase() });
  return User.findOne({ studentId: key });
};

const toStudent = (s) => ({ id: s._id, fullName: s.fullName, studentId: s.studentId, major: s.major });

// Show recorded outcomes and enrolled courses in their attended academic years.
// In-progress courses have no final grade and do not contribute to GPA.
async function loadRecords(studentId, termIds) {
  const records = await CourseRegistration.find({
    student: studentId,
    $or: [
      { academicResult: { $in: RESULTS } },
      { status: 'registered', academicResult: null },
    ],
    ...(termIds ? { term: { $in: termIds } } : {}),
  })
    .populate({ path: 'offering', populate: { path: 'course', select: 'code name creditHours' } })
    .lean();
  return records.filter((record) => record.offering?.course);
}

// Shared by the JSON endpoint and the PDF download.
async function loadTerms(studentId, year) {
  const terms = await Term.find({ academicYear: year }).select('name academicYear').lean();
  const records = await loadRecords(studentId, terms.map((t) => t._id));

  return terms
    .filter((t) => records.some((r) => String(r.term) === String(t._id)))
    .sort((a, b) => SEASONS.indexOf(a.name) - SEASONS.indexOf(b.name))
    .map((t) => ({
      id: t._id,
      name: t.name,
      courses: records
        .filter((r) => String(r.term) === String(t._id))
        .map((r) => {
          const inProgress = !RESULTS.includes(r.academicResult);
          return {
            code: r.offering.course.code,
            name: r.offering.course.name,
            creditHours: r.offering.course.creditHours,
            result: inProgress ? 'in_progress' : r.academicResult,
            grade: inProgress ? null : r.grade || null,
            numericGrade: inProgress ? null : numericGrade(r.grade),
            // Makeup grades are not currently stored in academic-history registrations.
            firstMakeupGrade: null,
            secondMakeupGrade: null,
          };
        })
        .sort((a, b) => a.code.localeCompare(b.code)),
    }));
}

const readYear = (req) =>
  typeof req.query.academicYear === 'string' ? req.query.academicYear.trim() : '';

// Returns the student whose transcript may be shown, or null after sending the error response.
async function resolveStudent(req, res) {
  const role = req.user && req.user.role;
  const key = typeof req.query.student === 'string' ? req.query.student.trim() : '';

  if (isStudentRole(role)) {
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
    if (!student || !isStudentRole(student.role)) {
      res.status(404).json({ message: 'No student matches that ID or email' });
      return null;
    }
    return student;
  }

  res.status(403).json({ message: 'You are not allowed to view transcripts' });
  return null;
}

// GET /api/transcripts/years?student=<id|studentId|email>
// The academic years with recorded outcomes or enrolled courses, newest first.
exports.years = async (req, res) => {
  try {
    const student = await resolveStudent(req, res);
    if (!student) return;

    const records = await loadRecords(student._id);
    const termIds = [...new Set(records.map((record) => String(record.term)))];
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
  const year = readYear(req);
  if (!ACADEMIC_YEAR.test(year)) {
    return res.status(400).json({ message: 'Choose an academic year such as 2025/2026' });
  }

  try {
    const student = await resolveStudent(req, res);
    if (!student) return;

    const terms = await loadTerms(student._id, year);
    if (terms.length === 0) {
      return res.status(404).json({ message: `No transcript courses for ${year}` });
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
      return res.status(404).json({ message: `No transcript courses for ${year}` });
    }

    const PDFDocument = require('pdfkit');
    const doc = new PDFDocument({ size: 'A4', margin: 40 });
    const fileName = `transcript-${student.studentId || 'student'}-${year.replace('/', '-')}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
    doc.pipe(res);

    const COLS = [
      { header: 'Code', width: 65 },
      { header: 'Course', width: 130 },
      { header: 'Credits', width: 40 },
      { header: 'Result', width: 60 },
      { header: 'Grade / numeric', width: 80 },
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
        const grade = c.result === 'in_progress' ? 'Pending'
          : c.numericGrade == null ? c.grade : `${c.grade} (${c.numericGrade.toFixed(1)})`;
        drawRow([c.code, c.name, c.creditHours, RESULT_LABELS[c.result], grade, c.firstMakeupGrade, c.secondMakeupGrade], y, false);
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
