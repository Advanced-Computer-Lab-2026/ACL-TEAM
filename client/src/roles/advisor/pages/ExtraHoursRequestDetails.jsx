import { Link, useParams } from 'react-router-dom';
import { PageHeader, Alert } from '../../../ui';
import api from '../../../api';
import useApiData from '../../../hooks/useApiData';
import {
  RequestStatusBadges, RequestOverviewCard, RequestCostCard, RequestEligibilityCard, RequestHistoryCard, RequestPaymentsCard,
} from '../../shared/components/ExtraHoursRequestCards';

// Req 95 - Advisor: the status and decision history of an extra-hours request I made.

export default function ExtraHoursRequestDetails() {
  const { id } = useParams();
  const { data, loading, error } = useApiData(
    () => api.get(`/extra-hours-requests/${encodeURIComponent(id)}`).then((res) => res.data),
    'Could not load the extra-hours request'
  );
  const back = <Link className="btn btn-secondary" to="/advisor/extra-hours-requests">Back to requests</Link>;
  if (loading) return <><PageHeader title="Extra-hours request" actions={back} /><Alert>Loading the extra-hours request…</Alert></>;
  if (error) return <><PageHeader title="Extra-hours request" actions={back} /><Alert kind="error">{error}</Alert></>;

  const r = data.request;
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
          </div>
        )}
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
