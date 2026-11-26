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

function SessionContent({ code, name, type, room }) {
  return <>
    <strong className="schedule-session-code">{code}</strong>
    <span className="schedule-session-name">{name}</span>
    <div className="schedule-session-details">
      <span className="schedule-session-type">{type}</span>
      <span className="schedule-session-room">{room}</span>
    </div>
  </>;
}

// Shared weekly timetable used for both a student's own schedule and eligible
// whole-schedule swap destinations.
// Optional picking (the slot-change request): sessionProps(item) returns null or
// { selected, disabled, note, label, onSelect } to make that session a button; options are
// extra sessions ({ day, startTime, endTime, code, type, groupNumber, room, note, label, onChoose })
// drawn with a dashed outline; notice is shown above the grid.
export default function WeeklySchedule({ courses, title = 'Weekly schedule', ariaLabel = 'Weekly schedule', sessionProps, options = [], notice }) {
  const sessions = sessionsFor(courses);
  const gridColumns = `minmax(6rem, 0.5fr) repeat(${SLOTS.length}, minmax(0, 1fr))`;

  return (
    <section className="schedule-section" aria-label={ariaLabel}>
      <div className="schedule-section-heading"><h2>{title}</h2></div>
      {notice}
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
            {day === 'Friday' || ![...sessions, ...options].some((session) => session.day === day && scheduleSlotIndex(session) >= 0) ? (
              <div className="schedule-day-off">Free</div>
            ) : SLOTS.map((slot, index) => {
              const items = sessions.filter((session) => session.day === day && scheduleSlotIndex(session) === index);
              const choices = options.filter((option) => option.day === day && scheduleSlotIndex(option) === index);
              return (
                <div className={`schedule-cell${items.length || choices.length ? ' has-sessions' : ''}`} key={slot.key}>
                  <span className="schedule-mobile-slot">Slot {index + 1}</span>
                  {items.map((item, itemIndex) => {
                    const pick = sessionProps?.(item);
                    const className = `schedule-session session-${item.type.toLowerCase()}`;
                    const key = `${item.code}-${item.type}-${itemIndex}`;
                    if (!pick) return <article className={className} key={key}><SessionContent {...item} /></article>;
                    return (
                      <button type="button" className={`${className} is-pickable${pick.selected ? ' is-selected' : ''}`} key={key}
                        aria-pressed={pick.disabled ? undefined : Boolean(pick.selected)} aria-label={pick.label} disabled={pick.disabled} onClick={pick.onSelect}>
                        <SessionContent {...item} />
                        {pick.note && <span className="schedule-session-note">{pick.note}</span>}
                      </button>
                    );
                  })}
                  {choices.map((option) => (
                    <button type="button" className={`schedule-session schedule-option session-${option.type.toLowerCase()}`} key={option.id}
                      aria-label={option.label} onClick={option.onChoose}>
                      <SessionContent code={option.code} name={`Group ${option.groupNumber}`} type={option.type} room={option.room} />
                      {option.note && <span className="schedule-session-note">{option.note}</span>}
                    </button>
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
