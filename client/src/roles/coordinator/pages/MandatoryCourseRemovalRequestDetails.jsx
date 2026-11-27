import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader, Card, Alert, Badge, Button, Field, formatDateTime, PageLoader } from '../../../ui';
import { useToast, withToast } from '../../../feedback/ToastContext';
import api from '../../../api';

const STATUS_TONE = { Pending: 'warning', Approved: 'success', Rejected: 'danger' };
const DECISIONS = [['Approved', 'Approve'], ['Rejected', 'Reject']];

export default function MandatoryCourseRemovalRequestDetails() {
  const { id } = useParams();
  const toast = useToast();
  const [request, setRequest] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [decision, setDecision] = useState(''); // no default: the coordinator chooses
  const [decisionError, setDecisionError] = useState('');
  const [responseNote, setResponseNote] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let active = true;
    api.get(`/mandatory-course-removal-requests/${id}`)
      .then(({ data }) => {
        if (!active) return;
        setRequest(data);
        setResponseNote(data.responseNote || '');
      })
      .catch((err) => {
        if (!active) return;
        setError(err.response?.data?.message || 'Could not load the request');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [id]);

  const submitDecision = async (event) => {
    event.preventDefault();
    if (!decision) {
      setDecisionError('Choose approve or reject');
      event.currentTarget.querySelector('input[name="decision"]')?.focus();
      return;
    }
    setSaving(true);
    try {
      const { data } = await withToast(toast, () => api.patch(`/mandatory-course-removal-requests/${id}`, { status: decision, responseNote }),
        { success: (response) => response.data.message, error: 'Could not save the decision' });
      // The reply is the bare request (ids, not names), so keep the loaded student/advisor/course.
      const { status, responseNote: note, reviewedAt } = data.request;
      setRequest((current) => ({ ...current, status, responseNote: note, reviewedAt }));
    } catch {
      // withToast already showed the error; the form keeps the coordinator's choice for a retry.
    } finally {
      setSaving(false);
    }
  };

  const courseCode = request?.course?.code || request?.courseCode;
  return (
    <>
      <PageHeader title="Mandatory-course removal request"
        subtitle={request ? `${request.student?.fullName || 'Student'} · ${courseCode}` : undefined}
        meta={request && <Badge tone={STATUS_TONE[request.status]}>{request.status}</Badge>}
        actions={<Link className="btn btn-secondary" to="/coordinator/mandatory-course-removal-requests">Back to list</Link>} />
      {loading && <PageLoader>Loading request…</PageLoader>}
      {error && <Alert kind="error">{error}</Alert>}
      {request && (
        <div className="removal-layout">
          <Card title="Request details">
            <div className="removal-case">
              <p className="removal-course"><strong>{courseCode}</strong>{request.course?.name && <> · {request.course.name}</>}</p>
              <p className="removal-rule"><Badge tone="info">{request.reasonType}</Badge>
                {request.relatedCourseCode && <span className="text-muted">with {request.relatedCourseCode}</span>}</p>
              <div>
                <p className="text-muted text-small">Advisor's reason</p>
                <p className="removal-reason">{request.reason}</p>
              </div>
            </div>
            <dl className="details-list">
              <dt>Student</dt><dd>{request.student?.fullName} · {request.student?.studentId}</dd>
              <dt>Advisor</dt><dd>{request.advisor?.fullName}<span className="removal-secondary">{request.advisor?.email}</span></dd>
              <dt>Submitted</dt><dd>{formatDateTime(request.submittedAt)}</dd>
            </dl>
          </Card>
          {request.status !== 'Pending' ? (
            <Card title="Decision">
              <dl className="details-list">
                <dt>Response note</dt><dd className="removal-note">{request.responseNote || <span className="text-muted">—</span>}</dd>
                {request.reviewedAt && <><dt>Decided</dt><dd>{formatDateTime(request.reviewedAt)}</dd></>}
              </dl>
            </Card>
          ) : (
          <Card title="Decision">
            <form onSubmit={submitDecision}>
              <fieldset className="choice-group" aria-label="Decision" aria-invalid={decisionError ? true : undefined}>
                <div className="choice-grid is-compact">{DECISIONS.map(([value, label]) => <label key={value} className={decision === value ? 'choice is-selected' : 'choice'}>
                  <input type="radio" name="decision" value={value} checked={decision === value} disabled={saving} onChange={() => { setDecision(value); setDecisionError(''); }} />
                  <span className="choice-text"><span className="choice-label">{label}</span></span>
                </label>)}</div>
                {decisionError && <p className="field-error mt-2" role="alert">{decisionError}</p>}
              </fieldset>
              <Field as="textarea" label="Response note" name="responseNote" rows="4" value={responseNote} onChange={(event) => setResponseNote(event.target.value)} hint="The advisor and the student see this note" />
              <div className="toolbar is-flush">
                <Button loading={saving} type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save decision'}</Button>
              </div>
            </form>
          </Card>
          )}
        </div>
      )}
    </>
  );
}
