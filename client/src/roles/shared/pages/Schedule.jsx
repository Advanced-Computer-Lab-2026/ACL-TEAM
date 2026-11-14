import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Alert, EmptyState, Table, Card, Button } from '../../../ui';
import api from '../../../api';
import WeeklySchedule from '../components/WeeklySchedule';
import GoogleCalendarPanel from '../components/GoogleCalendarPanel';
import { useAuth } from '../../../context/AuthContext';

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
  // Keep legacy offerings visible in the nearest standard period.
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
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const [reviewError, setReviewError] = useState('');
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
  const confirmReview = async () => {
    setReviewBusy(true); setReviewError('');
    try {
      await api.post('/schedules/me/confirm-review', { reviewVersion: data.review.version });
      setData((await api.get('/schedules/me')).data);
    } catch (err) { setReviewError(err.response?.data?.message || 'Could not confirm your review.'); }
    finally { setReviewBusy(false); }
  };
  const sessions = useMemo(() => courses.flatMap(getSessions), [courses]);
  const slots = SLOTS;

  const title = studentId ? 'Student schedule' : 'My schedule';
  const termLabel = data?.term ? `${data.term.name} ${data.term.academicYear}` : 'No active academic term';
  const gridColumns = `minmax(6rem, 0.5fr) repeat(${Math.max(slots.length, 1)}, minmax(0, 1fr))`;
  // Req 60 - the bachelor project has no weekly sessions, so it is listed with the courses.
  const project = data?.bachelorProject;
  const courseRows = [
    ...courses.map((course) => ({ ...course, id: course.registrationId || course.offeringId || course.code })),
    ...(project ? [{ id: 'bachelor-project', code: project.code, name: `${project.name} (${project.semester} term · ${project.creditHours} credit hours · no weekly sessions)` }] : []),
  ];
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

  const downloadSchedule = async () => {
    if (downloading || !hasPrintableSchedule) return;
    setDownloading(true);
    setDownloadError('');
    try {
      const response = await api.get('/schedules/me/pdf', { responseType: 'blob' });
      const url = URL.createObjectURL(response.data);
      const link = document.createElement('a');
      const filename = `schedule-${student.studentId || 'student'}-${data.term?.name || 'current'}-${data.term?.academicYear || ''}`
        .replace(/[^a-zA-Z0-9_-]/g, '-');
      link.href = url;
      link.download = `${filename}.pdf`;
      document.body.appendChild(link);
      try {
        link.click();
      } finally {
        link.remove();
        // Allow the browser to start reading the file before releasing its URL.
        window.setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
    } catch (err) {
      let message = 'Could not download the schedule PDF. Please try again.';
      if (err.response?.data instanceof Blob) {
        try {
          const details = JSON.parse(await err.response.data.text());
          message = details.message || message;
        } catch { /* Keep the fallback for non-JSON errors. */ }
      }
      setDownloadError(message);
    } finally {
      setDownloading(false);
    }
  };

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
                      </div>
                    ))}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {project && <p><strong>{project.code} {project.name}</strong> · {project.semester} term · {project.creditHours} credit hours (no weekly sessions)</p>}
      </section>
      <div className="schedule-page-heading">
        <h1 className="schedule-page-title">{title}</h1>
        {!studentId && (
          <div className="schedule-actions">
            <button
              className="btn btn-primary schedule-print-button"
              type="button"
              onClick={() => window.print()}
              disabled={!hasPrintableSchedule}
              title={hasPrintableSchedule ? 'Print your current schedule' : hasAssignedSessions ? 'Your schedule has not been processed yet' : 'There are no assigned sessions to print'}
            >
              Print schedule
            </button>
            <button
              className="btn btn-secondary schedule-print-button"
              type="button"
              onClick={downloadSchedule}
              disabled={!hasPrintableSchedule || downloading}
              aria-busy={downloading}
              title={hasPrintableSchedule ? 'Download your current schedule as a PDF' : hasAssignedSessions ? 'Your schedule has not been processed yet' : 'There are no assigned sessions to download'}
            >
              {downloading ? 'Downloading…' : 'Download schedule'}
            </button>
          </div>
        )}
      </div>
      {data.message && <Alert>{data.message}</Alert>}
      {!studentId && user?.role === 'Advising Student' && data.review && <Card title="Review your proposed schedule">
        <p>Check your courses and assigned sessions below. Request a slot change if needed, or confirm your review so staff can finalize the schedule.</p>
        {data.review.reviewedAt && <Alert kind="success">You have confirmed this schedule. Staff will finalize it after resolving any remaining approvals or payment choices.</Alert>}
        {data.review.pendingRequests && <Alert>Wait for your pending slot-change requests to be resolved before confirming your review.</Alert>}
        {reviewError && <Alert kind="error">{reviewError}</Alert>}
        <div className="toolbar is-flush">
          <Link className="btn btn-secondary" to="/advising-student/slot-changes">Request a slot change</Link>
          {!data.review.reviewedAt && <Button disabled={reviewBusy || !data.review.canConfirm} onClick={confirmReview}>Confirm I have reviewed this schedule</Button>}
          <Button variant="secondary" disabled={reviewBusy} onClick={async () => { setReviewBusy(true); setReviewError(''); try { setData((await api.get('/schedules/me')).data); } catch (err) { setReviewError('Could not refresh your schedule.'); } finally { setReviewBusy(false); } }}>Refresh schedule</Button>
        </div>
      </Card>}
      {downloadError && <Alert kind="error">{downloadError}</Alert>}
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

      {courseRows.length === 0 ? (
        <EmptyState>{data.term ? 'No registered courses in the current term.' : 'There is no current weekly schedule.'}</EmptyState>
      ) : (
        <>
          {courses.length > 0 && <WeeklySchedule courses={courses} />}

          <section className="schedule-section schedule-course-section" aria-label="Course list">
            <div className="schedule-section-heading">
              <h2>Registered Courses</h2>
              <span>{courseRows.length} course{courseRows.length === 1 ? '' : 's'}</span>
            </div>
            <div className="schedule-course-list">
              <Table
                rows={courseRows}
                empty="No registered courses."
                columns={[
                  { key: 'code', header: 'Course code' },
                  { key: 'name', header: 'Course name' },
                ]}
              />
            </div>
          </section>
        </>
      )}

      {!studentId && ['Normal Student', 'Advising Student'].includes(user?.role) && (
        <GoogleCalendarPanel hasTerm={Boolean(data.term)} fallbackScheduleReady={explicitStatus.toLowerCase() === 'processed'} />
      )}
    </main>
  );
}
