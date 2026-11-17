import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Alert, Badge, PageHeader } from '../../../ui';
import api from '../../../api';
import { useAuth } from '../../../context/AuthContext';
import { ROLE_PATHS } from '../../roleConfig';

function termTitle(term) {
  return `${term.name} ${term.academicYear}`;
}

export default function GraduationPlanView() {
  const { studentId: routeStudentId } = useParams();
  const { user } = useAuth();
  const studentId = user.role === 'Advising Student'
    ? user.id || user._id
    : routeStudentId;
  const base = ROLE_PATHS[user.role];
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notAvailable, setNotAvailable] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setNotAvailable(false);
    setResult(null);
    api.get(`/graduation-plans/${encodeURIComponent(studentId)}/view`)
      .then(({ data }) => {
        if (active) setResult(data);
      })
      .catch((requestError) => {
        if (!active) return;
        if (user.role === 'Advising Student' && requestError.response?.status === 404) {
          setNotAvailable(true);
          return;
        }
        setError(requestError.response?.data?.message || 'Could not load this graduation plan.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [studentId, user.role]);

  const back = user.role === 'Advising Student' ? null : (
    <Link className="btn btn-secondary" to={`${base}/students/${encodeURIComponent(studentId)}`}>
      Back to student details
    </Link>
  );
  const { student, plan } = result || {};

  return (
    <>
      <PageHeader
        title="Graduation plan"
        subtitle={student ? `${student.fullName} (${student.studentId})` : undefined}
        meta={plan && <Badge tone={plan.status === 'Accepted' ? 'success' : plan.status === 'Submitted' ? 'warning' : 'info'}>{plan.status || 'Draft'}</Badge>}
        actions={back}
      />
      {loading && <Alert>Loading graduation plan…</Alert>}
      {error && <Alert kind="error">{error}</Alert>}
      {notAvailable && (
        <Alert kind="warning">Your graduation plan will be visible here after the Coordinator accepts it.</Alert>
      )}
      {plan?.status === 'Draft' && (
        <Alert>This private draft is visible only to its creating Advisor.</Alert>
      )}
      {plan?.status === 'Submitted' && (
        <Alert kind="warning">This submitted plan is read-only while awaiting the Coordinator’s decision.</Alert>
      )}
      {plan?.status === 'Accepted' && (
        <Alert kind="success">The Coordinator accepted this plan, confirming the remaining requirements can be completed within one year.</Alert>
      )}
      {plan?.coordinatorDecision?.decision === 'Rejected' && (
        <Alert kind="warning">
          The Coordinator returned this plan as a private draft. Response: {plan.coordinatorDecision.responseNote}
        </Alert>
      )}
      {plan && (
        <>
          <div className="toolbar align-center">
            <Badge>{plan.remainingCourseCount} required courses</Badge>
            <Badge>{plan.totalCreditHours} planned credit hours</Badge>
            <span className="text-muted">Generated {new Date(plan.generatedAt).toLocaleString()}</span>
          </div>
          {plan.exitExamSubstitution?.decision === 'Approved' && (
            <Alert kind="success">
              {plan.exitExamSubstitution.courseCode} is represented by an approved exit exam.
            </Alert>
          )}
          {plan.assumptions?.map((assumption) => <Alert key={assumption}>{assumption}</Alert>)}
          {plan.terms?.length ? plan.terms.map((term) => (
            <section key={`${term.academicYear}:${term.name}`} className="mt-3">
              <h2>
                {termTitle(term)} · {term.creditHours}/{term.creditHourLimit} credit hours
                {term.approvedExtraHours > 0 ? ` (includes ${term.approvedExtraHours} approved extra hours)` : ''}
              </h2>
              <ul>
                {(term.courses || []).map((course) => (
                  <li key={course.code}>
                    <strong>{course.code}</strong> — {course.name} ({course.creditHours} credits)
                    {course.conditionalPrerequisites?.length
                      ? `; conditional on passing ${course.conditionalPrerequisites.join(', ')}`
                      : ''}
                  </li>
                ))}
              </ul>
            </section>
          )) : <p>No required courses remain.</p>}
          {!!plan.unassignedCourses?.length && (
            <section className="mt-3">
              <h2>Unassigned courses</h2>
              <ul>
                {plan.unassignedCourses.map((course) => (
                  <li key={course.code}>
                    <strong>{course.code}</strong> — {course.name}: {course.reason}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}
    </>
  );
}
