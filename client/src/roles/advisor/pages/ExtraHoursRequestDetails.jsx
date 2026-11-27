import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader, Alert, Button, ConfirmDialog, PageLoader } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import useApiData from '../../../hooks/useApiData';
import { useToast } from '../../../feedback/ToastContext';
import {
  RequestStatusBadges, RequestOverviewCard, RequestCostCard, RequestEligibilityCard, RequestHistoryCard, RequestPaymentsCard,
} from '../../shared/components/ExtraHoursRequestCards';

// Req 95 - Advisor: the status and decision history of an extra-hours request I made.
// Req 96 - withdraw it while the Coordinator has not decided it yet.

export default function ExtraHoursRequestDetails() {
  const { id } = useParams();
  const toast = useToast();
  const { data, loading, error } = useApiData(
    () => api.get(`/extra-hours-requests/${encodeURIComponent(id)}`).then((res) => res.data),
    'Could not load the extra-hours request'
  );
  const [updated, setUpdated] = useState(null); // the request as returned by a withdrawal
  const [confirming, setConfirming] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);

  const back = <Link className="btn btn-secondary" to="/advisor/extra-hours-requests">Back to requests</Link>;
  if (loading) return <><PageHeader title="Extra-hours request" actions={back} /><PageLoader>Loading the extra-hours request…</PageLoader></>;
  if (error) return <><PageHeader title="Extra-hours request" actions={back} /><Alert kind="error">{error}</Alert></>;

  const r = updated || data.request;
  const pending = r.decision.status === 'Pending';

  const withdraw = async () => {
    setWithdrawing(true);
    try {
      const { data: result } = await api.post(`/extra-hours-requests/${encodeURIComponent(id)}/withdraw`);
      setUpdated(result.request);
      toast.success(result.message);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not withdraw the extra-hours request'));
    } finally {
      setWithdrawing(false);
      setConfirming(false);
    }
  };

  return (
    <>
      <PageHeader
        title={<>Extra-hours request <span className="text-nowrap">{r.code}</span></>}
        subtitle={r.student ? `${r.student.fullName} · ${r.student.studentId}` : undefined}
        meta={<RequestStatusBadges request={r} />}
        actions={(
          <div className="toolbar is-flush">
            {back}
            {r.student && <Link className="btn btn-secondary" to={`/advisor/students/${r.student._id}`}>Open student</Link>}
            {pending && <Button variant="danger" disabled={withdrawing} onClick={() => setConfirming(true)}>Withdraw request</Button>}
          </div>
        )}
      />
      <div className="card-grid">
        <RequestOverviewCard request={r} showAdvisor={false} />
        <RequestEligibilityCard request={r} />
      </div>
      <RequestCostCard request={r} />
      <RequestHistoryCard request={r} />
      <RequestPaymentsCard records={data.records} />
      <ConfirmDialog open={confirming} title={`Withdraw ${r.code}?`}
        message="The Coordinator will no longer be able to decide this request, and the student is notified. This cannot be undone; send a new request if the hours are needed later."
        confirmLabel="Withdraw request" busyLabel="Withdrawing…" busy={withdrawing}
        onCancel={() => setConfirming(false)} onConfirm={withdraw} />
    </>
  );
}
