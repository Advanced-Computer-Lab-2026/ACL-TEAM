import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PageHeader, Card, Alert, Table, Badge, Button, HoverNote, PageLoader } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import useApiData from '../../../hooks/useApiData';
import { formatPaymentTime } from '../../shared/components/ExtraHoursRequestCards';
import {
  DECISION_TONE, SETTLEMENT_TONE, RECORD_TONE, egp, day, hoursText, settlementText, recordStatusText, pendingReversalOf,
} from '../../shared/extraHoursFormat';

// Req 95 - Advising Student: the extra-hours requests my Advisor made for me, with the
// Coordinator's decision and the settlement status. Each request opens its full history.
// Req 97 - my extra-hours payment and deferred-charge history, with each record's settlement
// option and status.

// The price per hour behind a request's total: one line when every course costs the same per hour,
// otherwise one line per course. Null when a course has no recorded price.
const priceNote = (r) => {
  const prices = r.items.map((item) => item.pricePerHour ?? (item.creditHours ? item.subtotal / item.creditHours : null));
  if (!prices.length || prices.some((price) => price === null || price === undefined || Number.isNaN(price))) return null;
  return new Set(prices).size === 1
    ? `${egp(prices[0])} per hour`
    : r.items.map((item, index) => `${item.code}: ${egp(prices[index])} per hour`);
};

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
  {
    key: 'totalCost', header: 'Total cost',
    render: (r) => {
      const note = priceNote(r);
      const total = <span className="text-nowrap">{egp(r.totalCost)}</span>;
      return note ? <HoverNote note={note}>{total}</HoverNote> : total;
    },
  },
  { key: 'decision', header: 'Coordinator decision', render: (r) => <Badge tone={DECISION_TONE[r.decision.status] || 'neutral'}>{r.decision.status}</Badge> },
  {
    key: 'settlement', header: 'Settlement status',
    render: (r) => (<>{r.settlement.status
      ? <Badge tone={SETTLEMENT_TONE[r.settlement.status] || 'neutral'}>{r.settlement.status}</Badge>
      : <span className="text-muted text-small">{r.decision.status === 'Pending' ? 'After approval' : '—'}</span>}
      {pendingReversalOf(r) && <><br /><Badge tone="warning">{pendingReversalOf(r).action}</Badge></>}</>),
  },
  { key: 'submittedAt', header: 'Submitted', render: (r) => <span className="text-nowrap">{day(r.submittedAt)}</span> },
];

// Req 97 - one row per payment attempt or deferred charge, plus an "Awaiting Payment Choice"
// row for every approved request the student has not settled yet.
const historyColumns = (retryPayment, retrying) => [
  { key: 'date', header: 'Date (Cairo time)', render: (row) => <span className="text-nowrap">{formatPaymentTime(row.relevantDate)}</span> },
  {
    key: 'request', header: 'Request and courses',
    render: (row) => (
      <>
        <Link className="text-nowrap" to={`/advising-student/extra-hours/${row.request}`}>{row.requestCode}</Link>
        {row.courses.map((course) => <span key={course.code} className="text-small text-muted"><br />{course.code} · {hoursText(course.creditHours)}</span>)}
      </>
    ),
  },
  { key: 'amount', header: 'Amount', render: (row) => <span className="text-nowrap">{egp(row.amount)}</span> },
  {
    key: 'option', header: 'Settlement option',
    render: (row) => (row.pendingChoice
      ? <span className="text-muted">Not chosen yet</span>
      : <>{settlementText(row)}{row.installment && <><br /><span className="text-muted text-small">{row.installment}</span></>}</>),
  },
  {
    key: 'status', header: 'Status',
    render: (row) => (
      <Badge tone={row.pendingChoice ? 'warning' : RECORD_TONE[row.status] || 'neutral'}>
        {row.pendingChoice ? 'Awaiting Payment Choice' : recordStatusText(row)}
      </Badge>
    ),
  },
  { key: 'reference', header: 'Reference', render: (row) => <span className="text-small text-nowrap">{row.reference || '—'}</span> },
  {
    key: 'action', header: 'Action',
    render: (row) => {
      const to = `/advising-student/extra-hours/${row.request}`;
      if (row.pendingChoice) return <Link className="btn btn-secondary" to={to}>Choose how to pay</Link>;
      if (row.status === 'Paid') return <Link className="btn btn-secondary" to={to}>View receipt</Link>;
      if (row.status === 'Outstanding') return <Link className="btn btn-secondary" to={to}>View confirmation</Link>;
      if (['Failed', 'Cancelled'].includes(row.status) && row.method === 'Gateway') return <Link className="btn btn-secondary" to={to} aria-disabled={retrying || undefined} onClick={(event) => retryPayment(event, row, to)}>Retry payment</Link>;
      return '—';
    },
  },
];

export default function ExtraHours() {
  const navigate = useNavigate();
  const [retryError, setRetryError] = useState('');
  const [retrying, setRetrying] = useState(false);
  const retryInProgress = useRef(false);
  useEffect(() => {
    if (!retryError) return;
    const dismissOnEscape = (event) => { if (event.key === 'Escape') setRetryError(''); };
    window.addEventListener('keydown', dismissOnEscape);
    return () => window.removeEventListener('keydown', dismissOnEscape);
  }, [retryError]);
  const requests = useApiData(
    () => api.get('/extra-hours-requests').then((res) => res.data.requests),
    'Could not load your extra-hours requests'
  );
  const records = useApiData(
    () => api.get('/financial-records/mine').then((res) => res.data.records),
    'Could not load your payment history'
  );

  const retryPayment = async (event, row, to) => {
    event.preventDefault();
    if (retryInProgress.current) return;
    setRetryError('');
    const alreadyPaid = (requests.data || []).some((request) => String(request._id) === String(row.request) && request.settlement.status === 'Paid')
      || (records.data || []).some((record) => String(record.request) === String(row.request) && record.status === 'Paid');
    if (alreadyPaid) {
      setRetryError('This request is already paid. No further payment is needed.');
      return;
    }
    retryInProgress.current = true;
    setRetrying(true);
    try {
      // Recheck in case another tab completed payment since this list was loaded.
      const { data } = await api.get('/extra-hours-requests');
      const request = data.requests.find((item) => String(item._id) === String(row.request));
      if (!request) {
        setRetryError('This request is no longer available. Refresh the page to update your payment history.');
      } else if (request.settlement.status === 'Paid') {
        setRetryError('This request is already paid. No further payment is needed.');
      } else if (request.decision.status !== 'Approved' || request.hoursActive || !['Awaiting Payment Choice', 'Failed', 'Cancelled'].includes(request.settlement.status)) {
        setRetryError('This request cannot be paid again. Refresh the page to see its current status.');
      } else {
        navigate(to);
      }
    } catch (err) {
      setRetryError(getErrorMessage(err, 'Could not check the payment status. Please try again.'));
    } finally {
      retryInProgress.current = false;
      setRetrying(false);
    }
  };

  // Records, plus the approved requests that still wait for the student's payment choice
  const awaiting = (requests.data || [])
    .filter((r) => r.decision.status === 'Approved' && r.settlement.status === 'Awaiting Payment Choice')
    .filter((r) => !(records.data || []).some((record) => String(record.request) === String(r._id)))
    .map((r) => ({
      id: `await-${r._id}`, pendingChoice: true, request: r._id, requestCode: r.code, amount: r.totalCost,
      relevantDate: r.decision.at, courses: r.items.map(({ code, creditHours }) => ({ code, creditHours })),
    }));
  const historyRows = [
    ...awaiting,
    ...(records.data || []).map((record) => ({ ...record, id: record._id, courses: record.courses || [] })),
  ];

  return (
    <>
      {retryError && <div className="payment-retry-notice">
        <Alert kind="error"><span>{retryError}</span><Button variant="danger" onClick={() => setRetryError('')}>Dismiss</Button></Alert>
      </div>}
      <PageHeader title="Extra hours" subtitle="Extra-hours requests your Advisor made for you, with the Coordinator's decision and where the payment stands." />

      <Card title="Extra-hours requests">
        {requests.loading && <PageLoader>Loading your extra-hours requests…</PageLoader>}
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
          <Table columns={historyColumns(retryPayment, retrying)} rows={historyRows}
                 empty="You have no extra-hours payments or deferred charges yet." />
        )}
      </Card>
    </>
  );
}
