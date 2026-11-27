import { Badge } from '../../../ui';

// Graduation-plan terms, shared by the plan view and the Advisor's plan workspace.

export const termTitle = (term) => `${term.name} ${term.academicYear}`;
export const termKey = (term) => `${term.academicYear}:${term.name}`;

export const planStatusTone = (plan) => (plan?.status === 'Accepted' ? 'success' : plan?.status === 'Submitted' ? 'warning' : 'info');

// One planned term: its load against the credit-hour limit, then its courses.
export function PlanTerm({ term, courses = term.courses || [], creditHours = term.creditHours, afterWindow = false }) {
  const limit = term.creditHourLimit || creditHours || 1;
  return (
    <section className="card plan-term">
      <div className="plan-term-head">
        <h2>{termTitle(term)}</h2>
        {afterWindow && <Badge tone="warning">After the one-year window</Badge>}
      </div>
      <p className="plan-term-load">
        <strong>{creditHours}</strong> of {term.creditHourLimit} credit hours
        {term.approvedExtraHours > 0 && <span className="text-muted text-small"> · includes {term.approvedExtraHours} approved extra hours</span>}
      </p>
      <span className="credit-budget-bar" aria-hidden="true">
        <span className="is-load" style={{ '--share': `${Math.min(100, (creditHours / limit) * 100)}%` }} />
      </span>
      {courses.length
        ? <PlanCourses courses={courses} />
        : <p className="plan-term-empty">No courses in this term</p>}
    </section>
  );
}

export function PlanCourses({ courses, showReason = false }) {
  return (
    <table className="plan-courses">
      <thead><tr><th scope="col">Course</th><th scope="col" className="is-end">Credit hours</th></tr></thead>
      <tbody>
        {courses.map((course) => (
          <tr key={course.code}>
            <td>
              <span className="plan-course"><strong>{course.code}</strong> {course.name}</span>
              {course.conditionalPrerequisites?.length > 0 && (
                <span className="plan-course-note">Depends on passing {course.conditionalPrerequisites.join(', ')}</span>
              )}
              {showReason && course.reason && <span className="plan-course-note">{course.reason}</span>}
            </td>
            <td className="is-end">{course.creditHours ?? '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
