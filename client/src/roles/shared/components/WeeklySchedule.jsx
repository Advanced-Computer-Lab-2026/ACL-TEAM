const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'];
const SLOTS = [
  { key: '08:15-09:45', startTime: '08:15', endTime: '09:45' },
  { key: '10:00-11:30', startTime: '10:00', endTime: '11:30' },
  { key: '11:45-13:15', startTime: '11:45', endTime: '13:15' },
  { key: '13:45-15:15', startTime: '13:45', endTime: '15:15' },
  { key: '15:45-17:15', startTime: '15:45', endTime: '17:15' },
];
const SESSION_TYPES = [['lecture', 'Lecture'], ['tutorial', 'Tutorial'], ['lab', 'Lab']];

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
  let nearest = -1;
  let distance = Infinity;
  SLOTS.forEach((slot, index) => {
    const candidateDistance = Math.abs(minutes(session.startTime) - minutes(slot.startTime));
    if (candidateDistance < distance) {
      nearest = index;
      distance = candidateDistance;
    }
  });
  return nearest;
}

function sessionsFor(courses) {
  return courses.flatMap((course) => SESSION_TYPES.flatMap(([key, type]) => (course.schedule?.[key] || []).map((slot) => ({
    ...slot, type, code: course.code, name: course.name,
  }))));
}

// Shared weekly timetable used for both a student's own schedule and eligible
// whole-schedule swap destinations.
export default function WeeklySchedule({ courses, title = 'Weekly schedule', ariaLabel = 'Weekly schedule' }) {
  const sessions = sessionsFor(courses);
  const gridColumns = `minmax(6rem, 0.5fr) repeat(${SLOTS.length}, minmax(0, 1fr))`;

  return (
    <section className="schedule-section" aria-label={ariaLabel}>
      <div className="schedule-section-heading"><h2>{title}</h2></div>
      <div className="schedule-grid" style={{ '--schedule-columns': gridColumns }}>
        <div className="schedule-grid-header schedule-day-heading">Day</div>
        {SLOTS.map((slot, index) => (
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
            ) : SLOTS.map((slot, index) => {
              const items = sessions.filter((session) => session.day === day && scheduleSlotIndex(session) === index);
              return (
                <div className={`schedule-cell${items.length ? ' has-sessions' : ''}`} key={slot.key}>
                  <span className="schedule-mobile-slot">Slot {index + 1}</span>
                  {items.map((item, itemIndex) => (
                    <article className={`schedule-session session-${item.type.toLowerCase()}`} key={`${item.code}-${item.type}-${itemIndex}`}>
                      <strong className="schedule-session-code">{item.code}</strong>
                      <span className="schedule-session-name">{item.name}</span>
                      <div className="schedule-session-details">
                        <span className="schedule-session-type">{item.type}</span>
                        <span className="schedule-session-room">{item.room}</span>
                      </div>
                    </article>
                  ))}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}
