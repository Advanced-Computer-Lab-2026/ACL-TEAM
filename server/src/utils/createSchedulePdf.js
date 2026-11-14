const PDFDocument = require('pdfkit');

const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const SLOTS = [['08:15', '09:45'], ['10:00', '11:30'], ['11:45', '13:15'], ['13:45', '15:15'], ['15:45', '17:15']];
const TYPES = [['lecture', 'Lecture'], ['tutorial', 'Tutorial'], ['lab', 'Lab']];
const COLORS = { Lecture: '#e3f0f2', Tutorial: '#fdf3d9', Lab: '#e5f3ea' };
const minutes = (time) => Number(time.split(':')[0]) * 60 + Number(time.split(':')[1]);
const timeLabel = (time) => {
  const [h, m] = time.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
};

// Match the on-screen timetable's nearest standard slot for legacy times.
function slotIndex(session) {
  return SLOTS.reduce((best, slot, index) => (
    Math.abs(minutes(session.startTime) - minutes(slot[0])) <
    Math.abs(minutes(session.startTime) - minutes(SLOTS[best][0])) ? index : best
  ), 0);
}

module.exports = function createSchedulePdf({ student, term, courses, bachelorProject }) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 24,
      info: { Title: 'My Schedule', Author: 'Schedule Management System' } });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const left = 24;
    const width = doc.page.width - 48;
    const dayWidth = 72;
    const cellWidth = (width - dayWidth) / SLOTS.length;
    const bottom = doc.page.height - 28;
    const sessions = courses.flatMap((course) => TYPES.flatMap(([key, type]) =>
      (course.schedule[key] || []).map((slot) => ({ ...slot, code: course.code, name: course.name, type }))));
    let y;

    const cell = (x, top, w, h, fill) => {
      doc.rect(x, top, w, h).fillAndStroke(fill, '#d9dfe6');
    };
    const text = (value, x, top, w, size = 9, bold = false, color = '#1b2430') => {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(size).fillColor(color)
        .text(String(value), x, top, { width: w, align: 'center' });
    };
    const startPage = () => {
      doc.font('Helvetica-Bold').fontSize(18).fillColor('#16343b').text('My Schedule', left, 24);
      doc.font('Helvetica').fontSize(10).fillColor('#1b2430')
        .text(`${student.fullName || 'Student'}  |  ${student.studentId || 'Student ID unavailable'}`, left, 49, { width });
      doc.text(`${term.name} ${term.academicYear}  |  ${[student.major, student.faculty].filter(Boolean).join(' - ')}  |  Schedule: ${student.scheduleStatus || 'Processed'}`,
        left, doc.y + 4, { width });
      y = doc.y + 12;
      cell(left, y, width, 34, '#16343b');
      text('Day', left, y + 11, dayWidth, 10, true, '#ffffff');
      SLOTS.forEach((slot, index) => {
        const x = left + dayWidth + index * cellWidth;
        text(`Slot ${index + 1}`, x, y + 5, cellWidth, 10, true, '#ffffff');
        text(`${timeLabel(slot[0])} - ${timeLabel(slot[1])}`, x, y + 19, cellWidth, 8, false, '#ffffff');
      });
      y += 34;
    };

    startPage();
    DAYS.forEach((day) => {
      const daySessions = sessions.filter((session) => session.day === day);
      const cells = SLOTS.map((_, index) => daySessions.filter((session) => slotIndex(session) === index));
      const count = Math.max(1, ...cells.map((items) => items.length));
      // Multiple assigned sessions in a period get continuation rows, so none are clipped.
      for (let row = 0; row < count; row += 1) {
        const labels = cells.map((items) => {
          const s = items[row];
          return s ? `${s.code}\n${s.name}\n${s.type} - ${s.room || 'Room not assigned'}` : '';
        });
        doc.font('Helvetica').fontSize(9);
        const height = Math.max(56, ...labels.map((label) => doc.heightOfString(label, { width: cellWidth - 12 }) + 16));
        if (y + height > bottom) {
          doc.addPage();
          startPage();
        }
        cell(left, y, dayWidth, height, '#f5f7f9');
        text(row ? `${day}\n(continued)` : day, left + 4, y + 15, dayWidth - 8, 9, true);
        if (!daySessions.length) {
          cell(left + dayWidth, y, width - dayWidth, height, '#f0ebfa');
          text('Free', left + dayWidth, y + 20, width - dayWidth, 11, true, '#5b3f8c');
        } else {
          cells.forEach((items, index) => {
            const x = left + dayWidth + index * cellWidth;
            cell(x, y, cellWidth, height, COLORS[items[row]?.type] || '#ffffff');
            if (labels[index]) text(labels[index], x + 6, y + 8, cellWidth - 12);
          });
        }
        y += height;
      }
    });
    // Req 60 - the bachelor project has no weekly sessions; it is listed under the timetable.
    if (bachelorProject) {
      if (y + 24 > bottom) { doc.addPage(); y = 24; }
      doc.font('Helvetica-Bold').fontSize(10).fillColor('#1b2430')
        .text(`${bachelorProject.code} ${bachelorProject.name} - ${bachelorProject.semester} term, ${bachelorProject.creditHours} credit hours (no weekly sessions)`, left, y + 10, { width });
    }
    doc.end();
  });
};
