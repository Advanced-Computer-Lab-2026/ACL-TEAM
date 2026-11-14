import { Link } from 'react-router-dom';
import { PageHeader, Card, Alert, Table, Badge } from '../../../ui';
import api from '../../../api';
import useApiData from '../../../hooks/useApiData';
import { DECISION_TONE, SETTLEMENT_TONE, egp, day, hoursText } from '../../shared/extraHoursFormat';

// Req 95 - Advising Student: the extra-hours requests my Advisor made for me, with the
// Coordinator's decision and the settlement status. Each request opens its full history.

const requestColumns = [
  {
    key: 'code', header: 'Request',
    render: (r) => (
      <>
        <Link className="text-nowrap" to={`/advising-student/extra-hours/${r._id}`}>{r.code}</Link><br />
        <span className="text-muted text-small text-nowrap">{r.term ? `${r.term.name} ${r.term.academicYear}` : '—'}</span>
      </>
    ),
  },
  { key: 'advisor', header: 'Requested by', render: (r) => r.advisor?.fullName || '—' },
  {
    key: 'items', header: 'Courses and hours',
    render: (r) => r.items.map((item) => <span key={item.code} className="text-nowrap">{item.code} · {hoursText(item.creditHours)}<br /></span>),
  },
  { key: 'totalCost', header: 'Total cost', render: (r) => <span className="text-nowrap">{egp(r.totalCost)}</span> },
  { key: 'decision', header: 'Coordinator decision', render: (r) => <Badge tone={DECISION_TONE[r.decision.status] || 'neutral'}>{r.decision.status}</Badge> },
  {
    key: 'settlement', header: 'Settlement status',
    render: (r) => (r.settlement.status
      ? <Badge tone={SETTLEMENT_TONE[r.settlement.status] || 'neutral'}>{r.settlement.status}</Badge>
      : <span className="text-muted text-small">{r.decision.status === 'Pending' ? 'After approval' : '—'}</span>),
  },
  { key: 'submittedAt', header: 'Submitted', render: (r) => <span className="text-nowrap">{day(r.submittedAt)}</span> },
];

export default function ExtraHours() {
  const requests = useApiData(
    () => api.get('/extra-hours-requests').then((res) => res.data.requests),
    'Could not load your extra-hours requests'
  );

  return (
    <>
      <PageHeader title="Extra hours" subtitle="Extra-hours requests your Advisor made for you, with the Coordinator's decision and where the payment stands." />

      <Card title="Extra-hours requests">
        {requests.loading && <Alert>Loading your extra-hours requests…</Alert>}
        {requests.error && <Alert kind="error">{requests.error}</Alert>}
        {!requests.loading && !requests.error && (
          <Table columns={requestColumns} rows={requests.data}
                 empty="Your Advisor has not requested extra hours for you." />
        )}
      </Card>
    </>
  );
}
