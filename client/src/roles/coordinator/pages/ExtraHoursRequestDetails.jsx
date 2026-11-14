import { Link, useParams } from 'react-router-dom';
import { PageHeader, Card, Alert, Badge, Table } from '../../../ui';
import api from '../../../api';
import useApiData from '../../../hooks/useApiData';
import { DECISION_TONE, SETTLEMENT_TONE, egp, dateTime, hoursText } from '../../shared/extraHoursFormat';

// Req 84 - Coordinator: one extra-hours request with all its details: the student, the
// requesting Advisor, the courses and hours, the eligibility checks, the itemized cost,
// the Coordinator decision, the settlement status and the submission date.

const yesNo = (value) => (value ? 'Yes' : 'No');
const show = (value) => (value === null || value === undefined || value === '' ? '—' : value);

const costColumns = [
  { key: 'code', header: 'Course code' },
  { key: 'name', header: 'Course name' },
  { key: 'repeated', header: 'Price type', render: (item) => (item.repeated ? 'Repeated course' : 'New course') },
  { key: 'creditHours', header: 'Hours' },
  { key: 'pricePerHour', header: 'Price per hour', render: (item) => egp(item.pricePerHour) },
  { key: 'subtotal', header: 'Subtotal', render: (item) => egp(item.subtotal) },
];

const historyColumns = [
  { key: 'at', header: 'Date', render: (entry) => dateTime(entry.at) },
  { key: 'action', header: 'Action' },
  { key: 'by', header: 'By', render: (entry) => entry.by?.fullName || '—' },
  { key: 'note', header: 'Note', render: (entry) => (entry.note ? <span className="pre-wrap">{entry.note}</span> : '—') },
];

export default function ExtraHoursRequestDetails() {
  const { id } = useParams();
  const { data, loading, error } = useApiData(
    () => api.get(`/extra-hours-requests/${encodeURIComponent(id)}`).then((res) => res.data.request),
    'Could not load the extra-hours request'
  );
  const back = <Link className="btn btn-secondary" to="/coordinator/extra-hours-requests">Back to requests</Link>;

  if (loading) return <><PageHeader title="Extra-hours request" actions={back} /><Alert>Loading the extra-hours request…</Alert></>;
  if (error) return <><PageHeader title="Extra-hours request" actions={back} /><Alert kind="error">{error}</Alert></>;

  const r = data;
  const check = r.eligibility || {};
  return (
    <>
      <PageHeader
        title={`Extra-hours request ${r.code}`}
        subtitle={r.student ? `${r.student.fullName} · ${r.student.studentId}` : undefined}
        meta={(
          <>
            <Badge tone={DECISION_TONE[r.decision.status] || 'neutral'}>{r.decision.status}</Badge>
            {r.settlement.status && <Badge tone={SETTLEMENT_TONE[r.settlement.status] || 'neutral'}>{r.settlement.status}</Badge>}
          </>
        )}
        actions={back}
      />

      <div className="card-grid">
        <Card title="Request">
          <dl className="details-list">
            <dt>Student</dt>
            <dd>{r.student ? <>{r.student.fullName}<br /><span className="text-muted">{r.student.studentId} · {r.student.email}</span></> : '—'}</dd>
            <dt>Major and semester</dt>
            <dd>{r.student ? `${show(r.student.major)} · semester ${show(r.student.currentSemester)}` : '—'}</dd>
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

        <Card title="Decision and settlement">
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
            <dd>{r.settlement.status || <span className="text-muted">Starts after approval</span>}</dd>
            <dt>Extra hours active</dt>
            <dd>{yesNo(r.hoursActive)}</dd>
          </dl>
        </Card>
      </div>

      <Card title="Courses and itemized cost">
        <Table columns={costColumns} rows={r.items.map((item) => ({ ...item, id: item.code }))} empty="No courses on this request." />
        <dl className="details-list mt-3">
          <dt>Requested hours</dt>
          <dd>{hoursText(r.requestedHours)}</dd>
          <dt>Total cost</dt>
          <dd>{egp(r.totalCost)}</dd>
        </dl>
      </Card>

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
              <dt>Hours in the draft when requested</dt>
              <dd>{check.currentHours != null ? hoursText(check.currentHours) : '—'}</dd>
              <dt>Maximum hours</dt>
              <dd>{check.maxAllowedHours != null ? hoursText(check.maxAllowedHours) : '—'}</dd>
            </dl>
            {check.notes?.length > 0 && (
              <>
                <h3 className="section-title">Checks made when the request was sent</h3>
                <ul className="list-compact">{check.notes.map((text) => <li key={text}>{text}</li>)}</ul>
              </>
            )}
          </>
        )}
      </Card>

      <Card title="History">
        <Table columns={historyColumns} rows={r.history.map((entry, index) => ({ ...entry, id: `${entry.action}-${index}` }))}
               empty="No history yet." />
      </Card>
    </>
  );
}
