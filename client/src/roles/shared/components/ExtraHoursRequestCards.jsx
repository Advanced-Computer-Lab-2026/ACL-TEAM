import { Card, Badge, Table, Alert, MenuIcon } from '../../../ui';
import {
  DECISION_TONE, SETTLEMENT_TONE, RECORD_TONE, egp, day, dateTime, hoursText, historyTone, settlementText, pendingReversalOf,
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
// Tables name the clock once, in the column header; a single date names it after the time.
export const formatPaymentTime = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : paymentClock.format(date);
};
export const formatPaymentDateTime = (value) => {
  const time = formatPaymentTime(value);
  return time === '—' ? time : `${time} (Cairo)`;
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

// showAdvisor: the Advisor's own page leaves out the requesting Advisor (always themselves there).
export function RequestOverviewCard({ request: r, showStudent = true, showAdvisor = true }) {
  return (
    <Card title="Request">
      <dl className="details-list request-facts">
        {showStudent && (
          <>
            <dt>Student</dt>
            <dd>{r.student ? <>{r.student.fullName}<br /><span className="text-muted">{r.student.studentId} · {r.student.email}</span></> : '—'}</dd>
            <dt>Major and semester</dt>
            <dd>{r.student ? `${show(r.student.major)} · semester ${show(r.student.currentSemester)}` : '—'}</dd>
          </>
        )}
        {showAdvisor && (
          <>
            <dt>Requesting Advisor</dt>
            <dd>{r.advisor ? <>{r.advisor.fullName}<br /><span className="text-muted">{r.advisor.email}</span></> : '—'}</dd>
          </>
        )}
        <dt>Term</dt>
        <dd>{r.term ? `${r.term.name} ${r.term.academicYear}` : '—'}</dd>
        <dt>Submitted</dt>
        <dd>{dateTime(r.submittedAt)}</dd>
      </dl>
    </Card>
  );
}

const costColumns = [
  { key: 'code', header: 'Course code', render: (item) => <span className="text-nowrap">{item.code}</span> },
  { key: 'name', header: 'Course name' },
  { key: 'repeated', header: 'Price type', render: (item) => (item.repeated ? 'Repeated course' : 'New course') },
  { key: 'creditHours', header: 'Hours', align: 'end' },
  { key: 'pricePerHour', header: 'Price per hour', align: 'end', render: (item) => <span className="text-nowrap">{egp(item.pricePerHour)}</span> },
  { key: 'subtotal', header: 'Subtotal', align: 'end', render: (item) => <span className="text-nowrap">{egp(item.subtotal)}</span> },
];

export function RequestCostCard({ request: r }) {
  return (
    <Card title="Courses and itemized cost">
      <Table columns={costColumns} rows={r.items.map((item) => ({ ...item, id: item.code }))} empty="No courses on this request." />
      {r.items.length > 0 && (
        <p className="finrec-total"><span>Total</span> <span>{hoursText(r.requestedHours)}</span> <strong>{egp(r.totalCost)}</strong></p>
      )}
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
          <dl className="details-list request-facts">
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
  { key: 'at', header: 'Date (Cairo time)', render: (entry) => <span className="text-nowrap">{formatPaymentTime(entry.at)}</span> },
  { key: 'action', header: 'Status or decision', render: (entry) => <Badge tone={historyTone(entry.action)}>{entry.action}</Badge> },
  { key: 'by', header: 'By', render: (entry) => entry.by?.fullName || '—' },
  { key: 'note', header: 'Note', render: (entry) => (entry.note ? <span className="pre-wrap">{entry.note}</span> : '—') },
];

const lastEntry = (r, action) => [...(r.history || [])].reverse().find((entry) => entry.action === action);
const MARKER = { done: 'check', current: 'clock', failed: 'close', stopped: 'close' };

// Four steps: submitted, the Coordinator's decision, the settlement and the extra hours.
// done = finished, current = waiting on someone, failed = rejected or needs a retry, stopped = ended here,
// skipped = not needed because an earlier step ended the request, waiting = not reached yet.
function progressSteps(r) {
  const decision = r.decision.status;
  const ended = decision === 'Rejected' || decision === 'Withdrawn';
  const settlement = r.settlement.status;
  const settled = settlement === 'Paid' || settlement === 'Deferred to Next Installment';
  const reversed = settlement === 'Cancelled' || settlement === 'Refunded';
  const settledOn = settlement ? lastEntry(r, settlement)?.at : null;

  let decisionStep = { state: 'current', value: 'Waiting for a decision' };
  if (decision === 'Approved') decisionStep = { state: 'done', value: 'Approved' };
  else if (decision === 'Rejected') decisionStep = { state: 'failed', value: 'Rejected' };
  else if (decision === 'Withdrawn') decisionStep = { state: 'stopped', value: 'Withdrawn' };
  const decidedOn = r.decision.at || (decision !== 'Pending' ? lastEntry(r, decision)?.at : null);

  let settlementStep = { state: ended ? 'skipped' : 'waiting', value: ended ? 'Not needed' : 'Starts after approval' };
  if (decision === 'Approved') {
    settlementStep = { state: 'current', value: settlement || 'Awaiting Payment Choice' };
    if (settled) settlementStep.state = 'done';
    else if (reversed) settlementStep.state = 'stopped';
    else if (settlement === 'Failed') settlementStep.state = 'failed';
  }

  let hoursStep = { state: ended ? 'skipped' : 'waiting', value: ended ? 'Not needed' : 'After the settlement' };
  if (r.hoursActive) hoursStep = { state: 'done', value: 'In use' };
  else if (reversed) hoursStep = { state: 'stopped', value: 'Not active' };

  return [
    { name: 'Submitted', state: 'done', value: 'Sent to the Coordinator', detail: day(r.submittedAt) },
    { name: 'Coordinator decision', ...decisionStep, detail: decidedOn ? day(decidedOn) : null },
    { name: 'Settlement', ...settlementStep, detail: [r.settlement.option, settledOn ? day(settledOn) : null].filter(Boolean).join(' · ') },
    { name: 'Extra hours', ...hoursStep },
  ];
}

function RequestProgress({ request }) {
  return (
    <ol className="request-track" aria-label="Request progress">
      {progressSteps(request).map((step) => (
        <li key={step.name} className={`request-step is-${step.state}`} aria-current={step.state === 'current' ? 'step' : undefined}>
          <span className="request-step-marker" aria-hidden="true">{MARKER[step.state] && <MenuIcon name={MARKER[step.state]} />}</span>
          <span className="request-step-name">{step.name}</span>
          <span className="request-step-value">{step.value}</span>
          {step.detail && <span className="request-step-detail">{step.detail}</span>}
        </li>
      ))}
    </ol>
  );
}

// Req 95 - the Coordinator decision, where the settlement stands and every step so far
export function RequestHistoryCard({ request: r }) {
  const pending = pendingReversalOf(r);
  return (
    <Card title="Status and decision history">
      {pending && <Alert kind="warning"><strong>{pending.action} — awaiting Coordinator review.</strong><p className="mb-0">{pending.note}</p></Alert>}
      <RequestProgress request={r} />
      <h3 className="section-title">History</h3>
      <Table columns={historyColumns} rows={r.history.map((entry, index) => ({ ...entry, id: `${entry.action}-${index}` }))}
             empty="No history yet." />
    </Card>
  );
}

const recordColumns = [
  { key: 'date', header: 'Date (Cairo time)', render: (record) => <span className="text-nowrap">{formatPaymentTime(record.relevantDate)}</span> },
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
