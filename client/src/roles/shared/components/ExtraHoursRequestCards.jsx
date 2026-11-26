import { Card, Badge, Table, Alert } from '../../../ui';
import {
  DECISION_TONE, SETTLEMENT_TONE, RECORD_TONE, egp, dateTime, hoursText, historyTone, settlementText, pendingReversalOf,
} from '../extraHoursFormat';

// The parts of one extra-hours request that every role sees: the Coordinator (req 84) and,
// for the status and decision history, the Advisor and the student too (req 95). Each role's
// page adds its own actions around these cards.

const yesNo = (value) => (value ? 'Yes' : 'No');
const show = (value) => (value === null || value === undefined || value === '' ? '—' : value);
const paymentClock = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
  hourCycle: 'h23', timeZone: 'Africa/Cairo',
});
export const formatPaymentDateTime = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : `${paymentClock.format(date)} (Cairo)`;
};

export function RequestStatusBadges({ request }) {
  return (
    <>
      <Badge tone={DECISION_TONE[request.decision.status] || 'neutral'}>{request.decision.status}</Badge>
      {request.settlement.status && <Badge tone={SETTLEMENT_TONE[request.settlement.status] || 'neutral'}>{request.settlement.status}</Badge>}
      {pendingReversalOf(request) && <Badge tone="warning">{pendingReversalOf(request).action}</Badge>}
    </>
  );
}

export function RequestOverviewCard({ request: r, showStudent = true }) {
  return (
    <Card title="Request">
      <dl className="details-list">
        {showStudent && (
          <>
            <dt>Student</dt>
            <dd>{r.student ? <>{r.student.fullName}<br /><span className="text-muted">{r.student.studentId} · {r.student.email}</span></> : '—'}</dd>
            <dt>Major and semester</dt>
            <dd>{r.student ? `${show(r.student.major)} · semester ${show(r.student.currentSemester)}` : '—'}</dd>
          </>
        )}
        <dt>Requesting Advisor</dt>
        <dd>{r.advisor ? <>{r.advisor.fullName}<br /><span className="text-muted">{r.advisor.email}</span></> : '—'}</dd>
        <dt>Term</dt>
        <dd>{r.term ? `${r.term.name} ${r.term.academicYear}` : '—'}</dd>
        <dt>Submitted</dt>
        <dd>{dateTime(r.submittedAt)}</dd>
        <dt>Requested hours</dt>
        <dd>{hoursText(r.requestedHours)}</dd>
        <dt>Total cost</dt>
        <dd>{egp(r.totalCost)}</dd>
      </dl>
    </Card>
  );
}

const costColumns = [
  { key: 'code', header: 'Course code', render: (item) => <span className="text-nowrap">{item.code}</span> },
  { key: 'name', header: 'Course name' },
  { key: 'repeated', header: 'Price type', render: (item) => (item.repeated ? 'Repeated course' : 'New course') },
  { key: 'creditHours', header: 'Hours' },
  { key: 'pricePerHour', header: 'Price per hour', render: (item) => <span className="text-nowrap">{egp(item.pricePerHour)}</span> },
  { key: 'subtotal', header: 'Subtotal', render: (item) => <span className="text-nowrap">{egp(item.subtotal)}</span> },
];

export function RequestCostCard({ request: r }) {
  return (
    <Card title="Courses and itemized cost">
      <Table columns={costColumns} rows={r.items.map((item) => ({ ...item, id: item.code }))} empty="No courses on this request." />
      <dl className="details-list mt-3">
        <dt>Requested hours</dt>
        <dd>{hoursText(r.requestedHours)}</dd>
        <dt>Total cost</dt>
        <dd>{egp(r.totalCost)}</dd>
      </dl>
    </Card>
  );
}

export function RequestEligibilityCard({ request: r }) {
  const check = r.eligibility || {};
  return (
    <Card title="Eligibility checks">
      {!r.eligibility ? (
        <p className="text-muted mb-0">No eligibility checks were saved with this request.</p>
      ) : (
        <>
          <dl className="details-list">
            <dt>Result</dt>
            <dd>{check.passed ? <Badge tone="success">Passed</Badge> : <Badge tone="danger">Not passed</Badge>}</dd>
            <dt>On probation</dt>
            <dd>{yesNo(check.onProbation)}</dd>
            <dt>Graduates within one year</dt>
            <dd>{yesNo(check.graduatingWithinYear)}</dd>
            <dt>Standard allowance</dt>
            <dd>{check.standardAllowance != null ? hoursText(check.standardAllowance) : '—'}</dd>
            <dt>Hours in the draft when checked</dt>
            <dd>{check.currentHours != null ? hoursText(check.currentHours) : '—'}</dd>
            <dt>Maximum hours</dt>
            <dd>{check.maxAllowedHours != null ? hoursText(check.maxAllowedHours) : '—'}</dd>
          </dl>
          {check.notes?.length > 0 && (
            <>
              <h3 className="section-title">{r.decision.status === 'Approved' ? 'Checks confirmed on approval' : 'Checks made when the request was sent'}</h3>
              <ul className="list-compact">{check.notes.map((text) => <li key={text}>{text}</li>)}</ul>
            </>
          )}
        </>
      )}
    </Card>
  );
}

const historyColumns = [
  { key: 'at', header: 'Date', render: (entry) => <span className="text-nowrap">{formatPaymentDateTime(entry.at)}</span> },
  { key: 'action', header: 'Status or decision', render: (entry) => <Badge tone={historyTone(entry.action)}>{entry.action}</Badge> },
  { key: 'by', header: 'By', render: (entry) => entry.by?.fullName || '—' },
  { key: 'note', header: 'Note', render: (entry) => (entry.note ? <span className="pre-wrap">{entry.note}</span> : '—') },
];

const NO_SETTLEMENT = { Pending: 'Starts after approval', Rejected: 'None, the request was rejected', Withdrawn: 'None, the request was withdrawn' };

// Req 95 - the Coordinator decision, where the settlement stands and every step so far
export function RequestHistoryCard({ request: r }) {
  const pending = pendingReversalOf(r);
  return (
    <Card title="Status and decision history">
      {pending && <Alert kind="warning"><strong>{pending.action} — awaiting Coordinator review.</strong><p className="mb-0">{pending.note}</p></Alert>}
      <dl className="details-list">
        <dt>Coordinator decision</dt>
        <dd><Badge tone={DECISION_TONE[r.decision.status] || 'neutral'}>{r.decision.status}</Badge></dd>
        <dt>Response note</dt>
        <dd>{r.decision.note ? <span className="pre-wrap">{r.decision.note}</span> : '—'}</dd>
        <dt>Decided by</dt>
        <dd>{r.decision.by?.fullName || '—'}</dd>
        <dt>Decided on</dt>
        <dd>{dateTime(r.decision.at)}</dd>
        <dt>Settlement option</dt>
        <dd>{show(r.settlement.option)}</dd>
        <dt>Settlement status</dt>
        <dd>
          {r.settlement.status
            ? <Badge tone={SETTLEMENT_TONE[r.settlement.status] || 'neutral'}>{r.settlement.status}</Badge>
            : <span className="text-muted">{NO_SETTLEMENT[r.decision.status] || '—'}</span>}
        </dd>
        <dt>Extra hours active</dt>
        <dd>{r.hoursActive ? 'Yes, the hours and courses are in use' : 'No'}</dd>
      </dl>
      <h3 className="section-title">History</h3>
      <Table columns={historyColumns} rows={r.history.map((entry, index) => ({ ...entry, id: `${entry.action}-${index}` }))}
             empty="No history yet." />
    </Card>
  );
}

const recordColumns = [
  { key: 'date', header: 'Date', render: (record) => <span className="text-nowrap">{formatPaymentDateTime(record.relevantDate)}</span> },
  {
    key: 'option', header: 'Settlement',
    render: (record) => <>{settlementText(record)}{record.installment && <><br /><span className="text-muted text-small">{record.installment}</span></>}</>,
  },
  { key: 'amount', header: 'Amount', render: (record) => <span className="text-nowrap">{egp(record.amount)}</span> },
  { key: 'reference', header: 'Reference', render: (record) => <span className="text-small text-nowrap">{record.reference}</span> },
  {
    key: 'status', header: 'Status',
    render: (record) => (
      <>
        <Badge tone={RECORD_TONE[record.status] || 'neutral'}>{record.status}</Badge>
        {record.reversal?.reason && <><br /><span className="text-muted text-small">{record.reversal.kind}: {record.reversal.reason}</span></>}
      </>
    ),
  },
];

// The payment attempts and deferred charges behind the settlement status (req 95)
export function RequestPaymentsCard({ records }) {
  return (
    <Card title="Payments and deferred charges">
      <Table columns={recordColumns} rows={records}
             empty="No payment or deferred charge has been made for this request yet." />
    </Card>
  );
}
