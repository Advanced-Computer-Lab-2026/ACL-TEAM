import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import api from '../../../api';
import { Alert, Card, EmptyState, PageHeader } from '../../../ui';

const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const SLOTS = [
  { startTime: '08:15', endTime: '09:45' },
  { startTime: '10:00', endTime: '11:30' },
  { startTime: '11:45', endTime: '13:15' },
  { startTime: '13:45', endTime: '15:15' },
  { startTime: '15:45', endTime: '17:15' },
];

function formatTime(value) {
  if (!value) return '';
  const [hour, minute] = value.split(':').map(Number);
  const suffix = hour >= 12 ? 'PM' : 'AM';
  return `${hour % 12 || 12}:${String(minute).padStart(2, '0')} ${suffix}`;
}

function timeRange(startTime, endTime) {
  return `${formatTime(startTime)} - ${formatTime(endTime)}`;
}

function minuteOfDay(value) {
  const [hour, minute] = value.split(':').map(Number);
  return hour * 60 + minute;
}

function nearestSlotIndex(startTime) {
  const startMinute = minuteOfDay(startTime);
  return SLOTS.reduce((nearestIndex, slot, index) => (
    Math.abs(minuteOfDay(slot.startTime) - startMinute) < Math.abs(minuteOfDay(SLOTS[nearestIndex].startTime) - startMinute)
      ? index
      : nearestIndex
  ), 0);
}

export default function Schedule({ studentId: targetStudentId }) {
  const { studentId: routeStudentId } = useParams();
  const studentId = targetStudentId || routeStudentId;
  const staffView = Boolean(studentId);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setResult(null);
    api.get(staffView ? `/schedules/students/${encodeURIComponent(studentId)}` : '/schedules/me')
      .then(({ data }) => { if (active) setResult(data); })
      .catch((requestError) => {
        if (!active) return;
        if (requestError.response?.status === 404) setResult(null);
        else setError(requestError.response?.data?.message || 'Could not load the schedule. Please try again.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [staffView, studentId]);

  const courseRows = useMemo(() => (result?.schedule?.courses || []).flatMap((course) =>
    (course.components || []).map((component, index) => ({
      ...component,
      id: `${course.code}-${component.type}-${component.day}-${component.startTime}-${index}`,
      code: course.code,
      title: course.name,
      componentLabel: component.group ? `${component.type} (Group ${component.group})` : component.type,
      day: component.day,
      slotIndex: nearestSlotIndex(component.startTime),
      time: timeRange(component.startTime, component.endTime),
      room: component.location || 'Not specified',
    }))
  ).filter((entry) => entry.day !== 'Friday'), [result]);

  const student = result?.student;
  const schedule = result?.schedule;
  return (
    <div className="schedule-page">
      <PageHeader
        title={staffView ? 'Student schedule' : 'My schedule'}
        subtitle={staffView && student ? `${student.fullName}${student.studentId ? ` | ${student.studentId}` : ''}` : undefined}
        actions={!staffView && String(schedule?.status).toLowerCase() === 'processed' ? (
          <button className="btn btn-primary schedule-print-button" type="button" onClick={() => window.print()}>
            Print / Save as PDF
          </button>
        ) : undefined}
      />
      {error && <Alert kind="error">{error}</Alert>}
      {loading ? <EmptyState>Loading schedule...</EmptyState> : !error && !schedule ? (
        <EmptyState>No current schedule is available to view.</EmptyState>
      ) : schedule && (
        <>
          <section className="schedule-student-summary" aria-label="Student and term details">
            <div className="schedule-summary-title">
              <h2>{student?.fullName || 'Student Schedule'}</h2>
              <p>{schedule.term || 'Current academic term'}</p>
            </div>
            <dl className="schedule-summary-details">
              {student?.studentId && <div><dt>Student ID</dt><dd>{student.studentId}</dd></div>}
              {(student?.major || student?.faculty) && <div><dt>Program</dt><dd>{[student.major, student.faculty].filter(Boolean).join(' - ')}</dd></div>}
              <div><dt>Schedule status</dt><dd>{schedule.status}</dd></div>
            </dl>
          </section>

          <Card title="Weekly Schedule">
            <div className="schedule-table-wrap">
              <table className="schedule-calendar" aria-label="Weekly class schedule">
                <thead>
                  <tr>
                    <th scope="col" className="schedule-day-heading">Day</th>
                    {SLOTS.map((slot, index) => (
                      <th scope="col" key={`${slot.startTime}-${slot.endTime}`}>
                        <span>Slot {index + 1}</span>
                        <small>{timeRange(slot.startTime, slot.endTime)}</small>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {DAYS.map((day) => {
                    const dayMeetings = courseRows.filter((entry) => entry.day === day);
                    const isDayOff = day === 'Friday' || dayMeetings.length === 0;
                    return (
                      <tr key={day} className={isDayOff ? 'schedule-free-day' : undefined}>
                        <th scope="row" className="schedule-day-cell">{day}</th>
                        {SLOTS.map((slot, index) => {
                          const meetings = isDayOff ? [] : dayMeetings.filter((entry) => entry.slotIndex === index);
                          return (
                            <td
                              key={`${day}-${slot.startTime}-${slot.endTime}`}
                              data-slot={`Slot ${index + 1} (${timeRange(slot.startTime, slot.endTime)})`}
                              className={`schedule-calendar-cell${isDayOff ? ' schedule-free-cell' : ''}`}
                            >
                              {meetings.map((meeting) => (
                                <article className={`schedule-meeting schedule-meeting-${meeting.type.toLowerCase()}`} key={meeting.id}>
                                  <strong>{meeting.code}</strong>
                                  <span>{meeting.title}</span>
                                  <small>{meeting.type}{meeting.group ? ` | Group ${meeting.group}` : ''}</small>
                                  <small>{meeting.room}</small>
                                  {meeting.time !== timeRange(slot.startTime, slot.endTime) && <small className="schedule-recorded-time">Recorded: {meeting.time}</small>}
                                </article>
                              ))}
                              {isDayOff && <span className="schedule-free-label">Free</span>}
                            </td>
                          );
                        })}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

        </>
      )}
    </div>
  );
}
