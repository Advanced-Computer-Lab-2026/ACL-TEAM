import { Link, useParams } from 'react-router-dom';
import { PageHeader, Alert } from '../../../ui';
import api from '../../../api';
import useApiData from '../../../hooks/useApiData';
import {
  RequestStatusBadges, RequestOverviewCard, RequestCostCard, RequestHistoryCard, RequestPaymentsCard,
} from '../../shared/components/ExtraHoursRequestCards';

// Req 95 - Advising Student: the status and decision history of one extra-hours request,
// with its courses, cost and the payments or deferred charges made for it.

export default function ExtraHoursRequest() {
  const { id } = useParams();
  const { data, loading, error } = useApiData(
    () => api.get(`/extra-hours-requests/${encodeURIComponent(id)}`).then((res) => res.data),
    'Could not load the extra-hours request'
  );
  const back = <Link className="btn btn-secondary" to="/advising-student/extra-hours">Back to extra hours</Link>;
  if (loading) return <><PageHeader title="Extra-hours request" actions={back} /><Alert>Loading the extra-hours request…</Alert></>;
  if (error) return <><PageHeader title="Extra-hours request" actions={back} /><Alert kind="error">{error}</Alert></>;

  const r = data.request;
  return (
    <>
      <PageHeader
        title={<>Extra-hours request <span className="text-nowrap">{r.code}</span></>}
        subtitle={r.term ? `${r.term.name} ${r.term.academicYear}` : undefined}
        meta={<RequestStatusBadges request={r} />}
        actions={back}
      />
      <RequestHistoryCard request={r} />
      <RequestOverviewCard request={r} showStudent={false} />
      <RequestCostCard request={r} />
      <RequestPaymentsCard records={data.records} />
    </>
  );
}
