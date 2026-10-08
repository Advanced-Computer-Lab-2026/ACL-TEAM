import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Alert, EmptyState, Table } from '../../../ui';
import api from '../../../api';

const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const SLOTS = [
  { key: '08:15-09:45', startTime: '08:15', endTime: '09:45' },
  { key: '10:00-11:30', startTime: '10:00', endTime: '11:30' },
  { key: '11:45-13:15', startTime: '11:45', endTime: '13:15' },
  { key: '13:45-15:15', startTime: '13:45', endTime: '15:15' },
  { key: '15:45-17:15', startTime: '15:45', endTime: '17:15' },
];
const SESSION_TYPES = [
  ['lecture', 'Lecture'],
  ['tutorial', 'Tutorial'],
  ['lab', 'Lab'],
];

function minutes(time) {
  const [hours, mins] = time.split(':').map(Number);
  return hours * 60 + mins;
}

function formatTime(time) {
  const [hourValue, minuteValue] = time.split(':').map(Number);
  const period = hourValue >= 12 ? 'PM' : 'AM';
  return `${hourValue % 12 || 12}:${String(minuteValue).padStart(2, '0')} ${period}`;
}

function scheduleSlotIndex(session) {
  const exact = SLOTS.findIndex((slot) => slot.startTime === session.startTime && slot.endTime === session.endTime);
  if (exact !== -1) return exact;
  // Keep legacy offerings visible in the nearest standard period; the course list
  // and session card retain the actual stored time.
  let nearest = -1;
  let distance = Infinity;
  SLOTS.forEach((slot, index) => {
    const candidateDistance = Math.abs(minutes(session.startTime) - minutes(slot.startTime));
    if (candidateDistance < distance) {
      nearest = index;
      distance = candidateDistance;
    }
  });
  // Every valid assigned time must remain visible, even outside standard periods.
  return nearest;
}

function getSessions(course) {
  return SESSION_TYPES.flatMap(([key, type]) => (course.schedule?.[key] || []).map((slot) => ({
    ...slot,
    type,
    code: course.code,
    name: course.name,
  })));
}

export default function Schedule() {
  const { studentId } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const printView = useRef(null);

  useEffect(() => {
    const fitPrint = () => {
      const view = printView.current;
      if (!view) return;
      // A4 landscape with 8mm margins. CSS zoom changes pagination as well as
      // visual size, unlike transforms, so dense schedules stay on one page.
      const pageWidth = 281 * 96 / 25.4;
      const pageHeight = 194 * 96 / 25.4 - 4;
      // beforeprint can fire before the browser applies print media rules.
      // Reveal just this already-styled view briefly to measure its real size.
      view.style.display = 'block';
      view.style.zoom = '1';
      view.style.width = `${pageWidth}px`;
      for (let pass = 0; pass < 3; pass += 1) {
        const bounds = view.getBoundingClientRect();
        if (bounds.height <= pageHeight && bounds.width <= pageWidth + 1) break;
        const current = Number(view.style.zoom);
        const scale = current * Math.min(1, pageHeight / bounds.height, pageWidth / bounds.width);
        view.style.width = `${pageWidth / scale}px`;
        view.style.zoom = String(scale);
      }
      view.style.removeProperty('display');
    };
    const resetPrint = () => {
      printView.current?.style.removeProperty('zoom');
      printView.current?.style.removeProperty('width');
      printView.current?.style.removeProperty('display');
    };
    window.addEventListener('beforeprint', fitPrint);
    window.addEventListener('afterprint', resetPrint);
    return () => {
      window.removeEventListener('beforeprint', fitPrint);
      window.removeEventListener('afterprint', resetPrint);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setData(null);
    setError('');
    const path = studentId
      ? `/schedules/student/${encodeURIComponent(studentId)}`
      : '/schedules/me';
    api.get(path)
      .then(({ data: result }) => { if (!cancelled) setData(result); })
      .catch((err) => {
        if (!cancelled) setError(err.response?.data?.message || 'Could not load the current schedule');
      });
    return () => { cancelled = true; };
  }, [studentId]);

  const courses = data?.courses || [];
  const sessions = useMemo(() => courses.flatMap(getSessions), [courses]);
  const slots = SLOTS;

  const title = studentId ? 'Student schedule' : 'My schedule';
  const termLabel = data?.term ? `${data.term.name} ${data.term.academicYear}` : 'No active academic term';
  const gridColumns = `minmax(6rem, 0.5fr) repeat(${Math.max(slots.length, 1)}, minmax(0, 1fr))`;
  const courseRows = sessions.map((session, index) => ({ ...session, id: `${session.code}-${session.type}-${session.day}-${index}` }));
  const printRows = DAYS.map((day) => {
    const daySessions = sessions.filter((session) => session.day === day && scheduleSlotIndex(session) >= 0);
    return {
      day,
      isFree: day === 'Friday' || daySessions.length === 0,
      cells: slots.map((slot, index) => daySessions.filter((session) => scheduleSlotIndex(session) === index)),
    };
  });

  if (error) return <><h1 className="schedule-page-title">{title}</h1><Alert kind="error">{error}</Alert></>;
  if (!data) return <><h1 className="schedule-page-title">{title}</h1><Alert>Loading current schedule...</Alert></>;

  const student = data.student || {};
  const hasAssignedSessions = sessions.some((session) => session.day !== 'Friday');
  const explicitStatus = String(student.scheduleStatus || '').trim();
  const status = explicitStatus || (hasAssignedSessions ? 'Processed' : 'Not set');
  const hasPrintableSchedule = hasAssignedSessions && (!explicitStatus || explicitStatus.toLowerCase() === 'processed');
  return (
    <main className="schedule-page">
      <section ref={printView} className="schedule-print-view" aria-label="Printable weekly schedule">
        <header className="schedule-print-heading">
          <div>
            <h1>My Schedule</h1>
            <strong>{student.fullName || 'Student'}</strong>
            <span>{termLabel}</span>
          </div>
          <dl>
            <div><dt>Student ID</dt><dd>{student.studentId || 'Not available'}</dd></div>
            <div><dt>Program</dt><dd>{student.major ? `${student.major}${student.faculty ? ` - ${student.faculty}` : ''}` : 'Not specified'}</dd></div>
            <div><dt>Schedule status</dt><dd>{status}</dd></div>
          </dl>
        </header>
        <table className="schedule-print-table">
          <thead>
            <tr>
              <th scope="col">Day</th>
              {slots.map((slot, index) => (
                <th scope="col" key={slot.key}>Slot {index + 1}<span>{formatTime(slot.startTime)} - {formatTime(slot.endTime)}</span></th>
              ))}
            </tr>
          </thead>
          <tbody>
            {printRows.map((row) => (
              <tr key={row.day}>
                <th scope="row">{row.day}</th>
                {row.isFree ? (
                  <td className="schedule-print-free" colSpan={slots.length}>Free</td>
                ) : row.cells.map((items, index) => (
                  <td key={`${row.day}-${index}`}>
                    {items.map((item, itemIndex) => (
                      <div className={`schedule-print-course session-${item.type.toLowerCase()}`} key={`${item.code}-${itemIndex}`}>
                        <strong>{item.code}</strong>
                        <span>{item.name}</span>
                        <small>{item.type} · {item.room}</small>
                        <small>{formatTime(item.startTime)} - {formatTime(item.endTime)}</small>
                      </div>
                    ))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </section>
      <div className="schedule-page-heading">
        <h1 className="schedule-page-title">{title}</h1>
        {!studentId && (
          <button
            className="btn btn-primary schedule-print-button"
            type="button"
            onClick={() => window.print()}
            disabled={!hasPrintableSchedule}
            title={hasPrintableSchedule ? 'Print your current schedule' : hasAssignedSessions ? 'Your schedule has not been processed yet' : 'There are no assigned sessions to print'}
          >
            Print schedule
          </button>
        )}
      </div>
      <section className="schedule-overview" aria-labelledby="schedule-title">
        <div className="schedule-overview-identity">
          <div>
            <h2 id="schedule-title">{student.fullName || 'Student'}</h2>
            <p className="schedule-term-label">{termLabel}</p>
          </div>
        </div>
        <div className="schedule-overview-cards">
          <div className="schedule-info-card"><span>Student ID</span><strong>{student.studentId || 'Not available'}</strong></div>
          <div className="schedule-info-card"><span>Program</span><strong>{student.major ? `${student.major}${student.faculty ? ` - ${student.faculty}` : ''}` : 'Not specified'}</strong></div>
          <div className="schedule-info-card"><span>Schedule status</span><strong className={`schedule-status ${hasPrintableSchedule ? 'is-set' : ''}`}>{status}</strong></div>
        </div>
      </section>

      {courses.length === 0 ? (
        <EmptyState>{data.term ? 'No registered courses in the current term.' : 'There is no current weekly schedule.'}</EmptyState>
      ) : (
        <>
          <section className="schedule-section" aria-label="Weekly schedule">
            <div className="schedule-section-heading">
              <h2>Weekly Schedule</h2>
            </div>
            <div className="schedule-grid" style={{ '--schedule-columns': gridColumns }}>
              <div className="schedule-grid-header schedule-day-heading">Day</div>
              {slots.map((slot, index) => (
                <div className="schedule-grid-header schedule-slot-heading" key={slot.key}>
                  <strong>Slot {index + 1}</strong>
                  <span>{formatTime(slot.startTime)} - {formatTime(slot.endTime)}</span>
                </div>
              ))}
              {DAYS.map((day) => (
                <div className="schedule-day-row" key={day}>
                  <div className="schedule-day-label">{day}</div>
                  {day === 'Friday' || !sessions.some((session) => session.day === day && scheduleSlotIndex(session) >= 0) ? (
                    <div className="schedule-day-off">Free</div>
                  ) : slots.map((slot, index) => {
                    const items = sessions.filter((session) => session.day === day && scheduleSlotIndex(session) === index);
                    return (
                      <div className={`schedule-cell${items.length ? ' has-sessions' : ''}`} key={slot.key}>
                        <span className="schedule-mobile-slot">Slot {index + 1}</span>
                        {items.map((item, itemIndex) => (
                          <article className={`schedule-session session-${item.type.toLowerCase()}`} key={`${item.code}-${item.type}-${itemIndex}`}>
                            <strong>{item.code}</strong>
                            <span>{item.name}</span>
                            <small>{item.type}</small>
                            <small>{item.room}</small>
                            <small>Recorded: {formatTime(item.startTime)} - {formatTime(item.endTime)}</small>
                          </article>
                        ))}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </section>

          <section className="schedule-section schedule-course-section" aria-label="Course list">
            <div className="schedule-section-heading">
              <h2>Registered Courses</h2>
              <span>{courses.length} course{courses.length === 1 ? '' : 's'}</span>
            </div>
            <div className="schedule-course-list">
              <Table
                rows={courseRows}
                empty="No registered courses."
                columns={[
                  { key: 'code', header: 'Course code' },
                  { key: 'name', header: 'Course name' },
                  { key: 'type', header: 'Session' },
                  { key: 'day', header: 'Day' },
                  { key: 'time', header: 'Time', render: (session) => `${formatTime(session.startTime)} - ${formatTime(session.endTime)}` },
                  { key: 'room', header: 'Location' },
                ]}
              />
            </div>
          </section>
        </>
      )}
    </main>
  );
}
