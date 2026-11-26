import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Alert, Badge, Button, Card, Field, ConfirmDialog, PageHeader, formatDate, formatDateTime } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import useApiData from '../../../hooks/useApiData';
import { useToast, withToast } from '../../../feedback/ToastContext';
import { useAuth } from '../../../context/AuthContext';
import { ROLE_PATHS } from '../../roleConfig';

const EXIT_EXAM_TONES = { Pending: 'warning', Approved: 'success', Rejected: 'danger' };
const loadExitExam = () => api.get('/graduation-plans/me/exit-exam').then(({ data }) => data.request);

// Req 115: the status and Coordinator response for an exit-exam request the Advisor submitted.
function MyExitExamRequest() {
  const { data: request, loading, error, reload } = useApiData(loadExitExam, 'Could not load your exit-exam request.');
  if (loading) return null;
  return (
    <Card title="Exit-exam request">
      {error && (
        <>
          <Alert kind="error">{error}</Alert>
          <div className="mt-3"><Button variant="secondary" onClick={reload}>Try again</Button></div>
        </>
      )}
      {!error && !request && <p className="text-muted m-0">Your Advisor has not submitted an exit-exam request for you.</p>}
      {!error && request && (
        <dl className="details-list">
          <dt>Course</dt><dd>{request.courseCode}</dd>
          <dt>Status</dt><dd><Badge tone={EXIT_EXAM_TONES[request.status]}>{request.status}</Badge></dd>
          <dt>Submitted</dt><dd>{formatDate(request.createdAt)}</dd>
          <dt>Advisor's reason</dt><dd>{request.reason}</dd>
          <dt>Coordinator response</dt><dd>{request.status === 'Pending' ? 'Waiting for the Coordinator to decide.' : request.responseNote || 'No response note was given.'}</dd>
          {request.reviewedAt && <><dt>Decided</dt><dd>{formatDate(request.reviewedAt)}</dd></>}
        </dl>
      )}
    </Card>
  );
}

function termTitle(term) {
  return `${term.name} ${term.academicYear}`;
}

function CoordinatorPlanDecision({ studentId, onDecided }) {
  const toast = useToast();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmingRejection, setConfirmingRejection] = useState(false);
  const validNote = note.trim().length >= 3 && note.trim().length <= 1000;

  const decide = async (status) => {
    if (busy || !validNote) return;
    setBusy(true);
    setError('');
    try {
      const { data } = await withToast(toast, () => api.patch(`/graduation-plans/${encodeURIComponent(studentId)}`, {
        graduationPlanDecision: { status, responseNote: note.trim() },
      }), {
        success: status === 'Accepted' ? 'Graduation plan accepted.' : 'Graduation plan rejected and returned to the Advisor as a private draft.',
        error: 'Could not record the graduation-plan decision.',
      });
      onDecided(data.plan, note.trim());
    } catch (requestError) {
      setError(getErrorMessage(requestError, 'Could not record the graduation-plan decision.'));
    } finally {
      setBusy(false);
      setConfirmingRejection(false);
    }
  };

  return (
    <Card title="Review graduation plan">
      <p>Acceptance confirms that the remaining requirements can be completed within one year. Rejection returns the plan to its Advisor as a private draft.</p>
      {error && <Alert kind="error">{error}</Alert>}
      <Field as="textarea" name="graduation-plan-response" label="Response note" rows={4} required
        minLength={3} maxLength={1000} value={note} disabled={busy}
        hint="Write 3–1000 characters explaining your decision. The response is saved with the plan."
        onChange={(event) => { setNote(event.target.value); setError(''); }} />
      <div className="toolbar">
        <Button onClick={() => decide('Accepted')} disabled={busy || !validNote}>Accept plan</Button>
        <Button variant="danger" onClick={() => setConfirmingRejection(true)} disabled={busy || !validNote}>Reject plan</Button>
      </div>
      <ConfirmDialog open={confirmingRejection} title="Reject graduation plan?"
        message="The plan will return to its creating Advisor as a private draft for changes."
        confirmLabel="Reject plan" busyLabel="Saving decision…" busy={busy}
        onConfirm={() => decide('Rejected')} onCancel={() => setConfirmingRejection(false)} />
    </Card>
  );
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
  const [decisionOutcome, setDecisionOutcome] = useState(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setNotAvailable(false);
    setResult(null);
    setDecisionOutcome(null);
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
        <Alert kind="warning">{user.role === 'Coordinator'
          ? 'Course assignments are read-only. Review the plan below, then accept it or return it to the Advisor with a response note.'
          : 'This submitted plan is read-only while awaiting the Coordinator’s decision.'}</Alert>
      )}
      {plan?.status === 'Accepted' && (
        <Alert kind="success">The Coordinator accepted this plan, confirming the remaining requirements can be completed within one year.</Alert>
      )}
      {plan?.coordinatorDecision?.decision === 'Rejected' && (
        <Alert kind="warning">
          The Coordinator returned this plan as a private draft. Response: {plan.coordinatorDecision.responseNote}
        </Alert>
      )}
      {decisionOutcome?.status === 'Rejected' && <Alert kind="success">
        Graduation plan rejected and returned to the Advisor as a private draft. Response: {decisionOutcome.responseNote}
      </Alert>}
      {plan?.coordinatorDecision?.decision === 'Accepted' && plan.coordinatorDecision.responseNote && (
        <Card title="Coordinator response"><p className="pre-wrap mb-0">{plan.coordinatorDecision.responseNote}</p></Card>
      )}
      {plan && (
        <>
          <div className="toolbar align-center">
            <Badge>{plan.remainingCourseCount} required courses</Badge>
            <Badge>{plan.totalCreditHours} planned credit hours</Badge>
            <span className="text-muted">Generated {formatDateTime(plan.generatedAt)}</span>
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
      {user.role === 'Coordinator' && plan?.status === 'Submitted' && (
        <CoordinatorPlanDecision studentId={studentId} onDecided={(updatedPlan, responseNote) => {
          if (updatedPlan.status === 'Draft') {
            // Once rejected, the plan is private to its Advisor; remove its contents from this view.
            setDecisionOutcome({ status: 'Rejected', responseNote });
            setResult((current) => ({ ...current, plan: null }));
          } else {
            setResult((current) => ({ ...current, plan: updatedPlan }));
          }
        }} />
      )}
      {user.role === 'Advising Student' && <MyExitExamRequest />}
    </>
  );
}
