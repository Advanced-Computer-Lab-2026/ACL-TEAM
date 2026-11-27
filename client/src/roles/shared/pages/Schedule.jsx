import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Alert, EmptyState, Card, Button, ConfirmDialog, Field, PageLoader } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import WeeklySchedule from '../components/WeeklySchedule';
import GoogleCalendarPanel from '../components/GoogleCalendarPanel';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../feedback/ToastContext';
import { ROLE_PATHS } from '../../roleConfig';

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

  // Slot-change requests (reqs 40–42): the student picks one assigned session on the grid, the
  // groups that fit appear on it, and only the group they choose is sent to their advisor.
  const toast = useToast();
  const canChangeSlots = !studentId && user?.role === 'Advising Student' && Boolean(data?.review);
  const [change, setChange] = useState(null);
  const [changeError, setChangeError] = useState('');
  const [picking, setPicking] = useState(false);
  const [selected, setSelected] = useState(null);
  const [choice, setChoice] = useState(null);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  const pickNotice = useRef(null);
  const loadChange = useCallback(() => api.get('/schedules/slot-change-context')
    .then(({ data: result }) => { setChange(result); setChangeError(''); })
    .catch((err) => setChangeError(getErrorMessage(err, 'Could not load the sessions you can change.'))), []);
  useEffect(() => { if (canChangeSlots) loadChange(); }, [canChangeSlots, data, loadChange]);
  useEffect(() => { if (picking) { pickNotice.current?.scrollIntoView({ block: 'center' }); pickNotice.current?.focus({ preventScroll: true }); } }, [picking]);
  const stopPicking = () => { setPicking(false); setSelected(null); };
  const changeSlot = (item) => {
    const course = change?.courses?.find((c) => c.code === item.code);
    const slot = course?.slots.find((s) => s.type === item.type && s.groupNumber === item.groupNumber && s.day === item.day && s.startTime === item.startTime);
    return slot ? { course, slot } : null;
  };
  const sessionProps = picking ? (item) => {
    const match = changeSlot(item);
    if (!match) return null;
    const name = `${item.code} ${item.type} group ${item.groupNumber}, ${item.day} ${item.startTime}–${item.endTime}`;
    if (match.slot.pendingRequest) return { disabled: true, note: 'Change requested', label: `${name}: a change is already requested` };
    const isSelected = selected?.slot.id === match.slot.id;
    return { selected: isSelected, note: isSelected ? 'Selected' : undefined, label: `Change ${name}`, onSelect: () => setSelected(isSelected ? null : match) };
  } : undefined;
  const choices = picking && selected ? selected.slot.options.map((option) => ({
    ...option, code: selected.course.code,
    note: `${option.remainingSeats} seat${option.remainingSeats === 1 ? '' : 's'} left`,
    label: `Request ${selected.course.code} ${option.type} group ${option.groupNumber}, ${option.day} ${option.startTime}–${option.endTime}, room ${option.room}, ${option.remainingSeats} seats left`,
    onChoose: () => setChoice(option),
  })) : [];
  const pickMessage = !selected ? 'Select the session you want to change.'
    : !selected.slot.options.length ? `No other ${selected.slot.type.toLowerCase()} group of ${selected.course.code} has seats and fits your timetable. Select another session or cancel.`
      : `${selected.course.code} ${selected.slot.type.toLowerCase()}, group ${selected.slot.groupNumber}: ${selected.slot.options.length} other group${selected.slot.options.length === 1 ? ' fits' : 's fit'} your timetable, shown with a dashed outline. Choose one to send to your advisor.`;
  const sendRequest = async () => {
    setSending(true);
    try {
      const { data: result } = await api.post('/schedules/slot-change-requests', {
        courseCode: selected.course.code, currentSlotId: selected.slot.id, requestedSlotId: choice.id, preferenceNote: note.trim(),
      });
      toast.success(result.message);
      setChoice(null); setNote(''); stopPicking();
      api.get('/schedules/me').then(({ data: fresh }) => setData(fresh)).catch(() => {});
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not send your slot-change request.'));
      setChoice(null); loadChange();
    } finally { setSending(false); }
  };
  const slotLabel = (s) => `group ${s.groupNumber}, ${s.day} ${formatTime(s.startTime)}–${formatTime(s.endTime)}, room ${s.room}`;

  const title = studentId ? 'Student schedule' : 'My schedule';
  // Staff open this page from a student's details, so give them the way back.
  const backPath = studentId && ROLE_PATHS[user?.role];
  const backLink = backPath && (
    <div className="toolbar is-flush">
      <Link className="btn btn-secondary" to={`${backPath}/students/${encodeURIComponent(studentId)}`}>Back to student details</Link>
    </div>
  );
  const termLabel = data?.term ? `${data.term.name} ${data.term.academicYear}` : 'No active academic term';
  const gridColumns = `minmax(6rem, 0.5fr) repeat(${Math.max(slots.length, 1)}, minmax(0, 1fr))`;
  // Req 60 - the bachelor project has no weekly sessions, so it is shown under the timetable.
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

  if (error) return <><div className="schedule-page-heading"><h1 className="schedule-page-title">{title}</h1>{backLink}</div><Alert kind="error">{error}</Alert></>;
  if (!data) return <><div className="schedule-page-heading"><h1 className="schedule-page-title">{title}</h1>{backLink}</div><PageLoader>Loading current schedule...</PageLoader></>;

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
        {backLink}
      </div>
      {data.message && <Alert>{data.message}</Alert>}
      {!studentId && user?.role === 'Advising Student' && data.review && <Card title="Review your proposed schedule">
        <p>Check your courses and assigned sessions below. Request a slot change if needed, or confirm your review so staff can finalize the schedule.</p>
        {data.review.reviewedAt && <Alert kind="success">You have confirmed this schedule. Staff will finalize it after resolving any remaining approvals or payment choices.</Alert>}
        {data.review.pendingRequests && <Alert>Wait for your pending slot-change requests to be resolved before confirming your review.</Alert>}
        {reviewError && <Alert kind="error">{reviewError}</Alert>}
        {changeError && <Alert kind="error">{changeError}</Alert>}
        {change && !change.canRequest && change.unavailableReason && <Alert>Slot changes: {change.unavailableReason}</Alert>}
        <div className="toolbar is-flush">
          {picking
            ? <Button variant="danger" onClick={stopPicking}>Cancel slot change</Button>
            : <Button variant="secondary" disabled={!change?.canRequest} onClick={() => { setSelected(null); setPicking(true); }}>Request a slot change</Button>}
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
          {courses.length > 0 && <WeeklySchedule courses={courses} sessionProps={sessionProps} options={choices}
            notice={picking && <div className="schedule-pick-notice">
              <p ref={pickNotice} tabIndex={-1} role="status">{pickMessage}</p>
              <Button variant="danger" onClick={stopPicking}>Cancel</Button>
            </div>} />}

          {project && (
            <section className="schedule-section" aria-label="Bachelor project">
              <div className="schedule-section-heading"><h2>Bachelor project</h2></div>
              <p className="m-0">
                <strong>{project.code}</strong> {project.name} · {project.semester} term · {project.creditHours} credit hours · no weekly sessions
              </p>
            </section>
          )}
        </>
      )}

      {!studentId && ['Normal Student', 'Advising Student'].includes(user?.role) && (
        <GoogleCalendarPanel hasTerm={Boolean(data.term)} fallbackScheduleReady={explicitStatus.toLowerCase() === 'processed'} />
      )}
      <ConfirmDialog open={Boolean(choice && selected)} confirmVariant="primary" confirmLabel="Send request" busyLabel="Sending…" busy={sending}
        title={choice && selected ? `Request ${selected.course.code} ${choice.type.toLowerCase()} group ${choice.groupNumber}?` : ''}
        message={choice && selected ? `Your advisor will review moving you from ${slotLabel(selected.slot)} to ${slotLabel(choice)}. Your schedule stays as it is until they approve.` : ''}
        onCancel={() => setChoice(null)} onConfirm={sendRequest}>
        <Field name="slot-change-note" label="Note for your advisor (optional)" as="textarea" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} disabled={sending} />
      </ConfirmDialog>
    </main>
  );
}
