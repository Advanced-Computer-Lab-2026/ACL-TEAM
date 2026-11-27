import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Alert, Badge, Button, Card, Field, ConfirmDialog, PageHeader, formatDate, formatDateTime, PageLoader } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import useApiData from '../../../hooks/useApiData';
import { useToast, withToast } from '../../../feedback/ToastContext';
import { useAuth } from '../../../context/AuthContext';
import { ROLE_PATHS } from '../../roleConfig';
import { PlanCourses, PlanTerm, planStatusTone, termKey, termTitle } from '../components/PlanTerms';
import { AdvisorStudentPlan } from '../../advisor/components/StudentPlanWorkspace';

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

function CoordinatorPlanDecision({ studentId, onDecided, window: oneYearWindow }) {
  const toast = useToast();
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [confirmingRejection, setConfirmingRejection] = useState(false);
  const validNote = note.trim().length >= 3 && note.trim().length <= 1000;
  const outsideWindow = oneYearWindow?.fits === false;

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
      <p className="mt-0">Accept if the student can finish the remaining courses within one year. Reject to return the plan to its Advisor as a private draft.</p>
      {outsideWindow && (
        <Alert kind="warning">
          This plan runs past the one-year window
          {oneYearWindow.terms?.length ? ` (${termTitle(oneYearWindow.terms[0])} to ${termTitle(oneYearWindow.terms[oneYearWindow.terms.length - 1])})` : ''}, so it can&apos;t be accepted. Return it to the Advisor with a note.
        </Alert>
      )}
      {error && <Alert kind="error">{error}</Alert>}
      <Field as="textarea" name="graduation-plan-response" label="Response note" rows={4} required
        minLength={3} maxLength={1000} value={note} disabled={busy}
        hint="3 to 1,000 characters, saved with the plan."
        onChange={(event) => { setNote(event.target.value); setError(''); }} />
      <div className="toolbar is-flush">
        <Button onClick={() => decide('Accepted')} disabled={busy || !validNote || outsideWindow}>Accept plan</Button>
        <Button variant="danger" onClick={() => setConfirmingRejection(true)} disabled={busy || !validNote}>Reject plan</Button>
      </div>
      <ConfirmDialog open={confirmingRejection} title="Reject graduation plan?"
        message="The plan will return to its creating Advisor as a private draft for changes."
        confirmLabel="Reject plan" busyLabel="Saving decision…" busy={busy}
        onConfirm={() => decide('Rejected')} onCancel={() => setConfirmingRejection(false)} />
    </Card>
  );
}

function PlanViewer() {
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
  const { student, plan, oneYearWindow } = result || {};
  const reviewing = user.role === 'Coordinator' && plan?.status === 'Submitted';
  const windowKeys = oneYearWindow?.terms ? new Set(oneYearWindow.terms.map(termKey)) : null;
  const staff = user.role !== 'Advising Student';

  return (
    <>
      <PageHeader
        title="Graduation plan"
        subtitle={student ? `${student.fullName} (${student.studentId})` : undefined}
        meta={plan && <Badge tone={planStatusTone(plan)}>{plan.status || 'Draft'}</Badge>}
        actions={back}
      />
      {loading && <PageLoader>Loading graduation plan…</PageLoader>}
      {error && <Alert kind="error">{error}</Alert>}
      {notAvailable && (
        <Alert kind="warning">Your graduation plan will be visible here after the Coordinator accepts it.</Alert>
      )}
      {plan?.status === 'Draft' && (
        <Alert>This private draft is visible only to its creating Advisor.</Alert>
      )}
      {plan?.status === 'Submitted' && (
        <Alert>{user.role === 'Coordinator'
          ? 'The courses are read-only. Review the terms, then accept the plan or return it to the Advisor with a note.'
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
        <div className={reviewing ? 'plan-layout has-rail' : 'plan-layout'}>
          <div className="plan-main">
            <p className="plan-summary">
              <span><strong>{plan.remainingCourseCount}</strong> required courses</span>
              <span><strong>{plan.totalCreditHours}</strong> planned credit hours</span>
              {staff && oneYearWindow?.terms?.length > 0 && (
                <span>One-year window: {termTitle(oneYearWindow.terms[0])} to {termTitle(oneYearWindow.terms[oneYearWindow.terms.length - 1])}</span>
              )}
              <span>Created {formatDateTime(plan.generatedAt)}</span>
            </p>
            {plan.exitExamSubstitution?.decision === 'Approved' && (
              <Alert kind="success">
                {plan.exitExamSubstitution.courseCode} is represented by an approved exit exam.
              </Alert>
            )}
            {plan.assumptions?.length > 0 && (
              <Card title="Planning assumptions">
                <ul className="plan-notes">{plan.assumptions.map((assumption) => <li key={assumption}>{assumption}</li>)}</ul>
              </Card>
            )}
            {plan.terms?.length ? (
              <div className="plan-terms">
                {plan.terms.map((term) => (
                  <PlanTerm key={termKey(term)} term={term}
                    afterWindow={staff && Boolean(windowKeys) && Boolean(term.courses?.length) && !windowKeys.has(termKey(term))} />
                ))}
              </div>
            ) : <Card><p className="m-0">No required courses remain.</p></Card>}
            {!!plan.unassignedCourses?.length && (
              <Card title="Unassigned courses">
                <PlanCourses courses={plan.unassignedCourses} showReason />
              </Card>
            )}
          </div>
          {reviewing && (
            <aside className="plan-rail" aria-label="Plan review">
              <CoordinatorPlanDecision studentId={studentId} window={oneYearWindow} onDecided={(updatedPlan, responseNote) => {
                if (updatedPlan.status === 'Draft') {
                  // Once rejected, the plan is private to its Advisor; remove its contents from this view.
                  setDecisionOutcome({ status: 'Rejected', responseNote });
                  setResult((current) => ({ ...current, plan: null }));
                } else {
                  setResult((current) => ({ ...current, plan: updatedPlan }));
                }
              }} />
            </aside>
          )}
        </div>
      )}
      {user.role === 'Advising Student' && <MyExitExamRequest />}
    </>
  );
}

// The Advisor works on the plan here (generate, edit, submit); other roles view it.
export default function GraduationPlanView() {
  const { studentId } = useParams();
  const { user } = useAuth();
  return user.role === 'Advisor' ? <AdvisorStudentPlan key={studentId} studentId={studentId} fallback={<PlanViewer />} /> : <PlanViewer />;
}
