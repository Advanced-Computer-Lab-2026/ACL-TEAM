import { termKey, termTitle } from '../../shared/components/PlanTerms';

// Advisor: place each remaining course in one of the plan's terms, or leave it unplaced (req 106).
// One row per course and one radio per term, so every option shows at once. A term that would break a
// rule is disabled and says why: the course isn't offered then, its prerequisite order, or the
// term's credit-hour limit. The server checks the same rules on every save.

function blockedReason(course, term, terms, courses, placements, loads) {
  const key = termKey(term);
  if (placements[course.code] === key) return null;
  if (!course.offeringSeasons?.includes(term.name)) return 'Not offered';
  const index = terms.findIndex((item) => termKey(item) === key);
  const termIndex = (code) => terms.findIndex((item) => termKey(item) === placements[code]);
  const prerequisite = (course.prerequisites || []).find((code) => {
    const at = termIndex(code);
    return at >= 0 && at >= index;
  });
  if (prerequisite) return `Needs ${prerequisite} first`;
  const dependent = courses.find((item) => (item.prerequisites || []).includes(course.code)
    && termIndex(item.code) >= 0 && index >= termIndex(item.code));
  if (dependent) return `Must come before ${dependent.code}`;
  if (loads[key] + course.creditHours > term.creditHourLimit) return 'Over the limit';
  return null;
}

export default function PlanPlacementGrid({ terms, courses, placements, onPlace, disabled = false }) {
  const loads = Object.fromEntries(terms.map((term) => [
    termKey(term),
    courses.reduce((total, course) => (placements[course.code] === termKey(term) ? total + course.creditHours : total), 0),
  ]));

  return (
    <div className="table-wrap">
      <table className="table plan-grid" aria-label="Course placement">
        <thead>
          <tr>
            <th scope="col">Course</th>
            {terms.map((term) => (
              <th scope="col" key={termKey(term)} className="plan-grid-col">
                <span className="plan-grid-term">{termTitle(term)}</span>
                <span className="plan-grid-load"><strong>{loads[termKey(term)]}</strong> of {term.creditHourLimit} credit hours</span>
              </th>
            ))}
            <th scope="col" className="plan-grid-col">Not placed</th>
          </tr>
        </thead>
        <tbody>
          {courses.map((course) => {
            const placed = placements[course.code] || '';
            const radio = (value, label, reason) => {
              const reasonId = reason ? `reason-${course.code}-${value || 'none'}`.replace(/[^\w-]/g, '-') : undefined;
              return (
                <td key={value || 'none'} className={placed === value ? 'plan-grid-col is-placed' : 'plan-grid-col'}>
                  <label className={reason ? 'plan-grid-cell is-blocked' : 'plan-grid-cell'}>
                    <input type="radio" name={`placement-${course.code}`} value={value} checked={placed === value}
                      disabled={disabled || Boolean(reason)} aria-label={label} aria-describedby={reasonId}
                      onChange={() => onPlace(course.code, value)} />
                    {reason && <span id={reasonId} className="plan-grid-reason">{reason}</span>}
                  </label>
                </td>
              );
            };
            return (
              <tr key={course.code}>
                <th scope="row">
                  <span className="plan-course"><strong>{course.code}</strong> {course.name}</span>
                  <span className="plan-course-note">
                    {course.creditHours} credit hours · {course.offeringSeasons?.length ? course.offeringSeasons.join(', ') : 'No offering season'}
                    {course.prerequisites?.length > 0 && ` · After ${course.prerequisites.join(', ')}`}
                  </span>
                </th>
                {terms.map((term) => radio(
                  termKey(term),
                  `${course.code} in ${termTitle(term)}`,
                  blockedReason(course, term, terms, courses, placements, loads),
                ))}
                {radio('', `${course.code} not placed`, null)}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
