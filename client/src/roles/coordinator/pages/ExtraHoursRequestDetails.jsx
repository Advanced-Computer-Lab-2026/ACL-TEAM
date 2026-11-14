import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader, Alert } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import {
  RequestStatusBadges, RequestOverviewCard, RequestCostCard, RequestEligibilityCard, RequestHistoryCard, RequestPaymentsCard,
} from '../../shared/components/ExtraHoursRequestCards';

// Req 84 - Coordinator: one extra-hours request with all its details: the student, the
// requesting Advisor, the courses and hours, the eligibility checks, the itemized cost,
// the Coordinator decision, the settlement status and the submission date.
// Req 95 - its status and decision history, with the payments behind the settlement status.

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
  if (loading) return <><PageHeader title="Extra-hours request" actions={back} /><Alert>Loading the extra-hours request…</Alert></>;
  if (!data) return <><PageHeader title="Extra-hours request" actions={back} /><Alert kind="error">{error}</Alert></>;

  const r = data.request;
  return (
    <>
      <PageHeader
        title={`Extra-hours request ${r.code}`}
        subtitle={r.student ? `${r.student.fullName} · ${r.student.studentId}` : undefined}
        meta={<RequestStatusBadges request={r} />}
        actions={back}
      />
      <div className="card-grid">
        <RequestOverviewCard request={r} />
        <RequestEligibilityCard request={r} />
      </div>
      <RequestCostCard request={r} />
      <RequestHistoryCard request={r} />
      <RequestPaymentsCard records={data.records} />
    </>
  );
}
