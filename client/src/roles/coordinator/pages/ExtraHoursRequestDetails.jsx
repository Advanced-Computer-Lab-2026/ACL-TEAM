import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader, Alert, Card, Field, Button, PageLoader } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { useToast, withToast } from '../../../feedback/ToastContext';
import {
  RequestStatusBadges, RequestOverviewCard, RequestCostCard, RequestEligibilityCard, RequestHistoryCard, RequestPaymentsCard,
} from '../../shared/components/ExtraHoursRequestCards';

// Req 84 - Coordinator: one extra-hours request with all its details: the student, the
// requesting Advisor, the courses and hours, the eligibility checks, the itemized cost,
// the Coordinator decision, the settlement status and the submission date.
// Req 87 - approve or reject a pending request with a response note.
// Req 95 - its status and decision history, with the payments behind the settlement status.

// Req 87 - the decision form, shown while the request is Pending
function DecisionCard({ request, onDecided }) {
  const toast = useToast();
  const [decision, setDecision] = useState('');
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState({});
  const [refused, setRefused] = useState(null); // why approval is not possible now
  // An error disappears as soon as its field is changed
  const clearError = (name) => setFieldErrors((current) => (current[name] ? { ...current, [name]: undefined } : current));

  const submit = async (event) => {
    event.preventDefault();
    const errors = {};
    if (!decision) errors.decision = 'Choose Approve or Reject';
    if (!note.trim()) errors.note = 'Write a response note for the Advisor and the student';
    setFieldErrors(errors);
    setRefused(null);
    if (Object.keys(errors).length) return;
    setSaving(true);
    try {
      const res = await withToast(toast, () => api.post(`/extra-hours-requests/${request._id}/decision`, { decision, note }), {
        success: (result) => result.data.message,
        error: 'Could not save the decision',
      });
      onDecided(res.data.request);
    } catch (err) {
      const body = err.response?.data || {};
      if (body.errors) setFieldErrors(body.errors);
      if (body.problems?.length) setRefused(body.problems);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card title="Decision">
      <p className="text-muted mt-0">
        Approving confirms the eligibility checks and the itemized cost above, and lets the student choose to pay now or
        add the amount to the next installment. The extra hours and courses are only added after payment or deferral.
      </p>
      {refused && (
        <Alert kind="error">
          <strong>This request cannot be approved now.</strong>
          <ul className="list-compact">{refused.map((text) => <li key={text}>{text}</li>)}</ul>
          Reject it with a note, or ask the Advisor to send a new request.
        </Alert>
      )}
      <form onSubmit={submit} noValidate>
        <div className="form-grid">
          <Field as="select" name="decision" label="Decision" value={decision} disabled={saving} error={fieldErrors.decision}
                 onChange={(event) => { setDecision(event.target.value); clearError('decision'); }}>
            <option value="">Choose a decision</option>
            <option value="Approved">Approve</option>
            <option value="Rejected">Reject</option>
          </Field>
        </div>
        <Field as="textarea" name="note" label="Response note" rows={4} maxLength={1000} value={note} disabled={saving}
               error={fieldErrors.note} hint="The Advisor and the student both see this note."
               onChange={(event) => { setNote(event.target.value); clearError('note'); }} />
        <div className="toolbar">
          <Button loading={saving} type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save decision'}</Button>
        </div>
      </form>
    </Card>
  );
}

export default function ExtraHoursRequestDetails() {
  const { id } = useParams();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    api.get(`/extra-hours-requests/${encodeURIComponent(id)}`)
      .then((res) => active && setData(res.data))
      .catch((err) => active && setError(getErrorMessage(err, 'Could not load the extra-hours request')))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, [id]);

  const back = <Link className="btn btn-secondary" to="/coordinator/extra-hours-requests">Back to requests</Link>;
  if (loading) return <><PageHeader title="Extra-hours request" actions={back} /><PageLoader>Loading the extra-hours request…</PageLoader></>;
  if (!data) return <><PageHeader title="Extra-hours request" actions={back} /><Alert kind="error">{error}</Alert></>;

  const r = data.request;
  return (
    <>
      <PageHeader
        title={<>Extra-hours request <span className="text-nowrap">{r.code}</span></>}
        subtitle={r.student ? `${r.student.fullName} · ${r.student.studentId}` : undefined}
        meta={<RequestStatusBadges request={r} />}
        actions={back}
      />
      <div className="card-grid">
        <RequestOverviewCard request={r} />
        <RequestEligibilityCard request={r} />
      </div>
      <RequestCostCard request={r} />
      {r.decision.status === 'Pending' && (
        <DecisionCard request={r} onDecided={(request) => setData((current) => ({ ...current, request }))} />
      )}
      <RequestHistoryCard request={r} />
      <RequestPaymentsCard records={data.records} />
    </>
  );
}
