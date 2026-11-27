import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Badge, Button, Card, ConfirmDialog, Field, PageHeader, formatDateTime, PageLoader } from '../../../ui';
import api from '../../../api';
import { useToast, withToast } from '../../../feedback/ToastContext';
import { PlanCourses, PlanTerm, planStatusTone, termKey } from '../../shared/components/PlanTerms';
import PlanPlacementGrid from './PlanPlacementGrid';

// Advisor: one student's graduation plan (reqs 103-108). The Advisor creates a blank draft, places each
// remaining course in one of the next three terms, saves it unfinished if needed, submits it, deletes
// the private draft, and requests or records an exit exam for the sole unassigned failed course.

const LOCKED = ['Submitted', 'Accepted'];

function assignmentsForPlan(plan) {
  return Object.fromEntries([
    ...(plan.terms || []).flatMap((term) => (
      (term.courses || []).map((course) => [course.code, termKey(term)])
    )),
    ...(plan.exitExamSubstitution?.decision === 'Approved'
      ? []
      : (plan.unassignedCourses || []).map((course) => [course.code, ''])),
  ]);
}

const byCode = (a, b) => a.code.localeCompare(b.code, undefined, { numeric: true });
const assignmentList = (placements) => Object.entries(placements)
  .map(([courseCode, assignmentTermKey]) => ({ courseCode, termKey: assignmentTermKey }));

// What the Advisor should do next with this student's plan, for the overview list.
export function planNextStep(entry) {
  const { plan, exitExamRequest } = entry;
  if (entry.planReadError) return 'Check the saved plan';
  if (!plan) return 'Create a plan';
  if (plan.status === 'Submitted') return 'Waiting for the Coordinator';
  if (plan.status === 'Accepted') return 'Nothing, accepted';
  if (exitExamRequest?.status === 'Pending') return `Waiting for the ${exitExamRequest.courseCode} exit-exam decision`;
  const unassigned = (plan.unassignedCourses || []).filter((course) => plan.exitExamSubstitution?.decision !== 'Approved'
    || course.code !== plan.exitExamSubstitution.courseCode);
  if (unassigned.length === 1) return `Place ${unassigned[0].code} in a term`;
  if (unassigned.length > 1) return `Place ${unassigned.length} unassigned courses`;
  if (plan.coordinatorDecision?.decision === 'Rejected') return 'Revise and resubmit';
  return 'Submit to the Coordinator';
}

export default function StudentPlanWorkspace({ entry, onRefresh, disabled = false }) {
  const toast = useToast();
  const { student, plan, failedCourses = [], exitExamDecision, exitExamRequest } = entry;
  const [creating, setCreating] = useState(false);
  const [creationError, setCreationError] = useState('');
  const [placements, setPlacements] = useState(() => (plan ? assignmentsForPlan(plan) : {}));
  const [savingPlan, setSavingPlan] = useState(false);
  const placementsRef = useRef(placements);
  const savedRef = useRef(placements);
  const queuedRef = useRef(null);
  const savingRef = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirm, setConfirm] = useState('');
  const [examReason, setExamReason] = useState('');
  const [requestingExam, setRequestingExam] = useState(false);
  const [examChoice, setExamChoice] = useState(() => ({
    courseCode: failedCourses.some((course) => course.code === exitExamDecision?.courseCode)
      ? exitExamDecision.courseCode
      : failedCourses[0]?.code || '',
    decision: 'Passed',
  }));
  const [savingExam, setSavingExam] = useState(false);
  const [examError, setExamError] = useState('');
  const [examMessage, setExamMessage] = useState('');

  const busy = disabled || creating || savingPlan || submitting || deleting;
  const id = encodeURIComponent(student.id);

  // Take the server's copy of the plan whenever it reloads, unless a placement is still being saved.
  useEffect(() => {
    if (queuedRef.current || savingRef.current) return;
    const saved = plan ? assignmentsForPlan(plan) : {};
    placementsRef.current = saved;
    savedRef.current = saved;
    setPlacements(saved);
  }, [plan]);

  const createPlan = async () => {
    setCreating(true);
    setCreationError('');
    try {
      await api.post(`/graduation-plans/${id}/generate`);
      await onRefresh();
      toast.success('Graduation plan created as a private draft.');
    } catch (requestError) {
      setCreationError(requestError.response?.data?.message || 'Could not create this graduation plan.');
    } finally {
      setCreating(false);
    }
  };

  // Each placement saves straight away. Choices made while a save is running are sent together once it
  // finishes. If the server refuses one, the grid goes back to the last saved placements.
  const saveQueued = async () => {
    savingRef.current = true;
    setSavingPlan(true);
    let saved = true;
    while (queuedRef.current) {
      const next = queuedRef.current;
      queuedRef.current = null;
      try {
        await api.put(`/graduation-plans/${id}`, { assignments: assignmentList(next) });
        savedRef.current = next;
      } catch (requestError) {
        saved = false;
        queuedRef.current = null;
        placementsRef.current = savedRef.current;
        setPlacements(savedRef.current);
        toast.error(requestError.response?.data?.message || 'Could not update the graduation-plan draft.');
      }
    }
    if (saved) toast.success('Graduation-plan draft updated.');
    savingRef.current = false;
    setSavingPlan(false);
    await onRefresh();
  };

  const placeCourse = (courseCode, assignmentTermKey) => {
    const next = { ...placementsRef.current, [courseCode]: assignmentTermKey };
    placementsRef.current = next;
    queuedRef.current = next;
    setPlacements(next);
    if (!savingRef.current) saveQueued();
  };

  const submitPlan = async () => {
    setSubmitting(true);
    try {
      await withToast(toast, () => api.put(`/graduation-plans/${id}`, { status: 'Submitted' }), {
        success: 'Graduation plan submitted to the Coordinator.',
        error: 'Could not submit the graduation plan.',
      });
      setConfirm('');
      await onRefresh();
    } catch {
      // withToast reports the submission failure.
    } finally {
      setSubmitting(false);
    }
  };

  const deleteDraft = async () => {
    setDeleting(true);
    try {
      await withToast(toast, () => api.delete(`/graduation-plans/${id}`), {
        success: 'Private graduation-plan draft deleted.',
        error: 'Could not delete the private draft.',
      });
      setConfirm('');
      await onRefresh();
    } catch {
      // withToast reports the request failure.
    } finally {
      setDeleting(false);
    }
  };

  const recordExitExam = async (event) => {
    event.preventDefault();
    setSavingExam(true);
    setExamError('');
    setExamMessage('');
    try {
      const { data } = await api.post(`/graduation-plans/${id}/exit-exam`, examChoice);
      setExamMessage(data.message);
      await onRefresh();
    } catch (requestError) {
      setExamError(requestError.response?.data?.message || 'Could not record the exit-exam decision.');
    } finally {
      setSavingExam(false);
    }
  };

  const requestExitExam = async (event) => {
    event.preventDefault();
    setRequestingExam(true);
    try {
      await withToast(toast, () => api.post(`/graduation-plans/${id}/exit-exam`, {
        action: 'request',
        courseCode: unassigned[0]?.code,
        reason: examReason,
      }), {
        success: 'Exit-exam request sent to the Coordinator.',
        error: 'Could not submit the exit-exam request.',
      });
      setExamReason('');
      await onRefresh();
    } catch {
      // withToast reports the request failure.
    } finally {
      setRequestingExam(false);
    }
  };

  const locked = LOCKED.includes(plan?.status);
  const allCourses = [
    ...(plan?.terms || []).flatMap((term) => term.courses || []),
    ...(plan?.unassignedCourses || []),
  ];
  // The plan's courses in a fixed order, so a row stays put when its course moves to another term.
  // An approved exit-exam course has no placement, so it is left out.
  const planCourses = allCourses.filter((course) => course.code in placements).sort(byCode);
  const unassigned = planCourses.filter((course) => !placements[course.code]);
  const leftToPlace = unassigned.length;
  const plannedHours = planCourses.reduce((total, course) => (placements[course.code] ? total + course.creditHours : total), 0);

  // Req 108: only when the sole failed course is the one course the Advisor could not place.
  const canRequestExam = !locked && !savingPlan && failedCourses.length === 1
    && leftToPlace === 1 && unassigned[0].code === failedCourses[0].code
    && !exitExamRequest;
  const canRecordExam = !locked && exitExamRequest?.status === 'Approved'
    && failedCourses.some((course) => course.code === exitExamRequest.courseCode);
  const exitExam = (exitExamRequest || exitExamDecision || canRequestExam || canRecordExam || examError || examMessage) && (
    <div className="plan-exit-exam">
      {examError && <Alert kind="error">{examError}</Alert>}
      {examMessage && <Alert kind="success">{examMessage}</Alert>}
      {exitExamRequest && (
        <Alert kind={exitExamRequest.status === 'Approved' ? 'success' : exitExamRequest.status === 'Rejected' ? 'error' : 'warning'}>
          Exit-exam request for {exitExamRequest.courseCode}: {exitExamRequest.status}.
          {' '}{exitExamRequest.reason}
          {exitExamRequest.responseNote && ` Coordinator response: ${exitExamRequest.responseNote}`}
        </Alert>
      )}
      {exitExamDecision && (
        <Alert kind={exitExamDecision.decision === 'Passed' ? 'success' : 'warning'}>
          Exit-exam result for {exitExamDecision.courseCode}: {exitExamDecision.decision}.
        </Alert>
      )}
      {canRequestExam && (
        <form onSubmit={requestExitExam}>
          <Field as="textarea" label={`Why ${failedCourses[0].code} cannot be placed in the draft plan`}
            name={`exitExamReason-${student.id}`} value={examReason} required minLength={10} maxLength={1000}
            onChange={(event) => setExamReason(event.target.value)}
            hint="Explain why it can't be placed in the next Winter, Spring or Summer term, such as the course not being offered. The Coordinator decides." />
          <Button loading={requestingExam} type="submit" variant="secondary" disabled={requestingExam}>
            {requestingExam ? 'Requesting…' : 'Request exit exam'}
          </Button>
        </form>
      )}
      {canRecordExam && (
        <form onSubmit={recordExitExam}>
          <div className="form-grid">
            <Field as="select" label="Failed course covered by exit exam" name={`exitExamCourse-${student.id}`}
              value={examChoice.courseCode} onChange={(event) => setExamChoice((current) => ({ ...current, courseCode: event.target.value }))}>
              {failedCourses
                .filter((course) => !exitExamDecision || course.code === exitExamDecision.courseCode)
                .map((course) => <option key={course.code} value={course.code}>{course.code} {course.name}</option>)}
            </Field>
            <Field as="select" label="Exit-exam result" name={`exitExamDecision-${student.id}`}
              value={examChoice.decision} onChange={(event) => setExamChoice((current) => ({ ...current, decision: event.target.value }))}>
              <option value="Passed">Passed</option>
              <option value="Failed">Failed</option>
            </Field>
          </div>
          <Button loading={savingExam} type="submit" variant="secondary" disabled={savingExam}>
            {savingExam ? 'Recording…' : 'Record exit-exam result'}
          </Button>
        </form>
      )}
    </div>
  );

  return (
    <>
      {plan?.status === 'Submitted' && <Alert>This plan is read-only while awaiting the Coordinator’s decision.</Alert>}
      {plan?.status === 'Accepted' && (
        <Alert kind="success">The Coordinator accepted this plan, confirming the remaining requirements can be completed within one year.</Alert>
      )}
      {plan?.coordinatorDecision?.decision === 'Rejected' && (
        <Alert kind="warning">The Coordinator returned this plan as a private draft. Response: {plan.coordinatorDecision.responseNote}</Alert>
      )}
      {creationError && <Alert kind="error">{creationError}</Alert>}
      {entry.planReadError && <Alert kind="warning">Could not verify whether a saved plan exists. {entry.planReadError}</Alert>}

      {!plan && (
        <Card title="No graduation plan yet">
          <p className="mt-0">Create a draft with the next Winter, Spring and Summer terms, then place each of the student&apos;s remaining required courses in a term. It stays private to you until you submit it.</p>
          <Button loading={creating} onClick={createPlan} disabled={busy || Boolean(entry.planReadError)}>
            {creating ? 'Creating plan…' : 'Create plan'}
          </Button>
        </Card>
      )}

      {plan && (
        <>
          {!locked && (
            <div className="toolbar align-center">
              <Button onClick={() => setConfirm('submit')} disabled={busy || leftToPlace > 0}>Submit final plan</Button>
              <span className="text-muted text-small" role="status">
                {savingPlan ? 'Saving…' : leftToPlace ? `Place ${leftToPlace === 1 ? '1 more course' : `${leftToPlace} more courses`} to submit` : 'Every course is placed'}
              </span>
              <span className="toolbar-end">
                <Button variant="danger" onClick={() => setConfirm('delete')} disabled={busy}>Delete draft</Button>
              </span>
            </div>
          )}
          <p className="plan-summary">
            <span><strong>{plan.remainingCourseCount}</strong> required courses</span>
            <span><strong>{locked ? plan.totalCreditHours : plannedHours}</strong> planned credit hours</span>
            <span>Created {formatDateTime(plan.generatedAt)}</span>
          </p>
          {plan.exitExamSubstitution?.decision === 'Passed' && (
            <Alert kind="success">A passed exit exam covers {plan.exitExamSubstitution.courseCode}, so that failed course is left out of this plan.</Alert>
          )}
          {plan.exitExamSubstitution?.decision === 'Approved' && (
            <Alert kind="success">{plan.exitExamSubstitution.courseCode} is represented by an approved exit exam and does not need a term.</Alert>
          )}
          {plan.assumptions?.length > 0 && (
            <Card title="Planning assumptions">
              <ul className="plan-notes">{plan.assumptions.map((assumption) => <li key={assumption}>{assumption}</li>)}</ul>
            </Card>
          )}
          {!planCourses.length ? <Card><p className="m-0">No required courses remain.</p></Card> : locked ? (
            <div className="plan-terms">
              {(plan.terms || []).map((term) => <PlanTerm key={termKey(term)} term={term} />)}
            </div>
          ) : (
            <Card title="Place courses">
              <p className="mt-0 text-muted">Choose a term for each course. Every choice is saved straight away. A term you can&apos;t choose says why. Leave a course in Not placed to finish it later.</p>
              <PlanPlacementGrid terms={plan.terms || []} courses={planCourses} placements={placements}
                onPlace={placeCourse} disabled={disabled || submitting || deleting} />
            </Card>
          )}
          {locked && unassigned.length > 0 && (
            <Card title="Unassigned courses">
              <PlanCourses courses={unassigned} showReason />
              {exitExam}
            </Card>
          )}
        </>
      )}
      {!(locked && unassigned.length) && exitExam && <Card title="Exit exam">{exitExam}</Card>}

      <ConfirmDialog
        open={confirm === 'delete'}
        title="Delete private draft?"
        message={`Delete the graduation-plan draft for ${student.fullName}? This cannot be undone.`}
        confirmLabel="Delete draft"
        busyLabel="Deleting…"
        busy={deleting}
        onConfirm={deleteDraft}
        onCancel={() => setConfirm('')}
      />
      <ConfirmDialog
        open={confirm === 'submit'}
        title="Submit final graduation plan?"
        message={`Submit ${student.fullName}'s final plan to the Coordinator? It will become read-only while awaiting a decision.`}
        confirmLabel="Submit plan"
        confirmVariant="primary"
        busyLabel="Submitting…"
        busy={submitting}
        onConfirm={submitPlan}
        onCancel={() => setConfirm('')}
      />
    </>
  );
}

// The Advisor's page for one student's plan. It loads from the Advisor's own list; a student who
// isn't on that list gets the read-only view (fallback), which applies the server's own access rules.
export function AdvisorStudentPlan({ studentId, fallback = null }) {
  const [entry, setEntry] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notListed, setNotListed] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const { data } = await api.get('/graduation-plans/mine');
      const found = (data.students || []).find((item) => item.student.id === studentId);
      setEntry(found || null);
      setNotListed(!found);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not load this graduation plan.');
    }
  }, [studentId]);

  useEffect(() => {
    setLoading(true);
    load().finally(() => setLoading(false));
  }, [load]);

  if (notListed) return fallback;
  const { student, plan } = entry || {};
  return (
    <>
      <PageHeader
        title="Graduation plan"
        subtitle={student ? `${student.fullName} (${student.studentId})` : undefined}
        meta={plan && <Badge tone={planStatusTone(plan)}>{plan.status || 'Draft'}</Badge>}
        actions={(
          <Link className="btn btn-secondary" to={`/advisor/students/${encodeURIComponent(studentId)}`}>
            Back to student details
          </Link>
        )}
      />
      {loading && <PageLoader>Loading graduation plan…</PageLoader>}
      {error && <Alert kind="error">{error}</Alert>}
      {plan?.status === 'Draft' && (
        <Alert>This private draft is visible only to you until you submit it.</Alert>
      )}
      {entry && <StudentPlanWorkspace entry={entry} onRefresh={load} />}
    </>
  );
}
