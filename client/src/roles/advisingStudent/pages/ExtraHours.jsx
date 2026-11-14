import { Link } from 'react-router-dom';
import { PageHeader, Card, Alert, Table, Badge } from '../../../ui';
import api from '../../../api';
import useApiData from '../../../hooks/useApiData';
import {
  DECISION_TONE, SETTLEMENT_TONE, RECORD_TONE, egp, day, hoursText, settlementText,
} from '../../shared/extraHoursFormat';

// Req 95 - Advising Student: the extra-hours requests my Advisor made for me, with the
// Coordinator's decision and the settlement status. Each request opens its full history.
// Req 97 - my extra-hours payment and deferred-charge history, with each record's settlement
// option and status.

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

// Req 97 - one row per payment attempt or deferred charge
const recordColumns = [
  { key: 'date', header: 'Date', render: (record) => <span className="text-nowrap">{day(record.relevantDate)}</span> },
  {
    key: 'request', header: 'Request',
    render: (record) => <Link className="text-nowrap" to={`/advising-student/extra-hours/${record.request}`}>{record.requestCode}</Link>,
  },
  {
    key: 'option', header: 'Settlement option',
    render: (record) => <>{settlementText(record)}{record.installment && <><br /><span className="text-muted text-small">{record.installment}</span></>}</>,
  },
  { key: 'amount', header: 'Amount', render: (record) => <span className="text-nowrap">{egp(record.amount)}</span> },
  { key: 'reference', header: 'Reference', render: (record) => <span className="text-small text-nowrap">{record.reference}</span> },
  { key: 'status', header: 'Status', render: (record) => <Badge tone={RECORD_TONE[record.status] || 'neutral'}>{record.status}</Badge> },
];

export default function ExtraHours() {
  const requests = useApiData(
    () => api.get('/extra-hours-requests').then((res) => res.data.requests),
    'Could not load your extra-hours requests'
  );
  const records = useApiData(
    () => api.get('/financial-records/mine').then((res) => res.data.records),
    'Could not load your payment history'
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

      <Card title="Payment and deferred-charge history">
        <p className="text-muted mt-0">Every payment attempt and every amount added to an installment for your extra hours, newest first.</p>
        {records.loading && <Alert>Loading your payment history…</Alert>}
        {records.error && <Alert kind="error">{records.error}</Alert>}
        {!records.loading && !records.error && (
          <Table columns={recordColumns} rows={records.data}
                 empty="You have no extra-hours payments or deferred charges yet." />
        )}
      </Card>
    </>
  );
}
