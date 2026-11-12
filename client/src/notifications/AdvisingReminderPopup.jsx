import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Badge, MenuIcon } from '../ui';
import { useNotifications } from './NotificationsContext';

// A persistent, non-modal notification: no focus stealing or timed dismissal.
// Dismissing marks the underlying notification read, including after a reload.
export default function AdvisingReminderPopup({ base }) {
  const { advisingReminder, markRead } = useNotifications();
  const { pathname } = useLocation();
  const [busy, setBusy] = useState(false);
  // The notification center already displays the reminder and its read controls.
  if (!advisingReminder || pathname === `${base}/notifications`) return null;
  const { notification, schedules, term, daysRemaining, openCount } = advisingReminder;
  const deadline = new Date(term.advisingDeadline);
  const dismiss = async () => {
    setBusy(true);
    try { await markRead(notification._id); }
    finally { setBusy(false); }
  };
  return (
    <section className="advising-reminder-popup" aria-labelledby="advising-reminder-title" aria-busy={busy}>
      <div className="advising-reminder-header">
        <span className="advising-reminder-icon"><MenuIcon name="notifications" /></span>
        <h2 id="advising-reminder-title">Advising deadline reminder</h2>
        <button type="button" className="advising-reminder-dismiss" aria-label="Dismiss advising reminder"
          disabled={busy} onClick={dismiss}><MenuIcon name="close" /></button>
      </div>
      <div className="advising-reminder-content">
        <p className="advising-reminder-summary" role="status" aria-live="polite" aria-atomic="true">
          <strong>{openCount} assigned schedule{openCount === 1 ? ' remains' : 's remain'} open.</strong>
          {' '}{daysRemaining === 1 ? 'Less than 24 hours left.' : `${daysRemaining} days left.`}
        </p>
        <p className="text-muted text-small">{term.name} · {term.academicYear}<br />Deadline: <time dateTime={deadline.toISOString()}>
          {deadline.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}
          {' at '}{deadline.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' })} UTC
        </time></p>
        <ul className="advising-reminder-students" aria-label="Students with open assigned schedules">
          {schedules.map((student) => (
            <li key={student._id}>
              <div><Link to={`${base}/students/${student._id}`}>{student.fullName}</Link>
                <span className="text-muted text-small">{student.studentId}{base === '/coordinator' && ` · ${student.advisor.fullName}`}</span>
              </div>
              <Badge tone="warning">{student.status}</Badge>
            </li>
          ))}
        </ul>
        <Link className="advising-reminder-footer" to={`${base}/notifications`}>View notifications <span aria-hidden="true">→</span></Link>
      </div>
    </section>
  );
}
