import { useCallback, useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, PageHeader, PageLoader, StatGrid, Table, formatDateTime } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { useToast, withToast } from '../../../feedback/ToastContext';
import { useNotifications } from '../../../notifications/NotificationsContext';

// Request turnaround tracker with auto-escalation (Coordinator).
// Shows how long each request type waits at each step, from the timestamps the requests and
// workflow actions already record, and the requests that are past their target time. The server
// escalates overdue requests to the Coordinator every hour; "Check for overdue requests" runs it now.

function duration(hours) {
  if (hours == null) return '—';
  const whole = Math.round(hours);
  if (whole < 1) return 'Under 1 hour';
  const days = Math.floor(whole / 24);
  const rest = whole % 24;
  const parts = [];
  if (days) parts.push(`${days} day${days === 1 ? '' : 's'}`);
  if (rest) parts.push(`${rest} hour${rest === 1 ? '' : 's'}`);
  return parts.join(' ');
}

const overdueColumns = [
  { key: 'type', header: 'Request', render: (item) => <span className="draft-course"><strong>{item.type}</strong><span className="text-muted text-small">{item.description}</span></span> },
  {
    key: 'student',
    header: 'Student',
    render: (item) => <span className="draft-course"><span>{item.student.fullName}</span><span className="text-muted text-small nowrap">{item.student.studentId}</span></span>,
  },
  { key: 'step', header: 'Waiting at', render: (item) => <span className="draft-course"><span>{item.step}</span><span className="text-muted text-small">Waiting on the {item.owner.toLowerCase()}</span></span> },
  { key: 'waitingHours', header: 'Waited', render: (item) => <span className="draft-course"><strong>{duration(item.waitingHours)}</strong><span className="text-muted text-small">Target {duration(item.targetHours)}</span></span> },
  {
    key: 'escalated',
    header: 'Escalation',
    render: (item) => (item.escalated
      ? <span className="draft-course"><span><Badge tone="success">Escalated</Badge></span>{item.escalatedAt && <span className="text-muted text-small">{formatDateTime(item.escalatedAt)}</span>}</span>
      : <Badge tone="warning">Not escalated yet</Badge>),
  },
];

const stepColumns = [
  { key: 'type', header: 'Request type' },
  { key: 'step', header: 'Step' },
  { key: 'targetHours', header: 'Target', render: (row) => duration(row.targetHours) },
  { key: 'completed', header: 'Completed', align: 'end' },
  { key: 'averageHours', header: 'Average wait', render: (row) => duration(row.averageHours) },
  { key: 'longestHours', header: 'Longest wait', render: (row) => duration(row.longestHours) },
  {
    key: 'withinTarget',
    header: 'Within target',
    render: (row) => (row.withinTarget == null ? '—' : <Badge tone={row.withinTarget >= 90 ? 'success' : row.withinTarget >= 60 ? 'warning' : 'danger'}>{row.withinTarget}%</Badge>),
  },
  { key: 'pending', header: 'Waiting now', align: 'end' },
  { key: 'oldestPendingHours', header: 'Oldest waiting', render: (row) => duration(row.oldestPendingHours) },
  { key: 'overdue', header: 'Overdue', render: (row) => (row.overdue ? <Badge tone="danger">{row.overdue}</Badge> : '0') },
];

export default function TurnaroundTracker() {
  const toast = useToast();
  const { loadList } = useNotifications();
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get('/turnaround');
      setReport(data);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load the turnaround tracker.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const escalate = async () => {
    setChecking(true);
    try {
      const { data } = await withToast(toast, () => api.post('/turnaround/escalate'), {
        success: (res) => res.data.message,
        error: 'Could not check for overdue requests.',
      });
      setReport(data.report);
      loadList(); // the new escalation notifications appear in the header bell straight away
    } catch { /* the toast already explains the failure */ } finally {
      setChecking(false);
    }
  };

  const summary = report?.summary;
  const overdue = (report?.overdue || []).map((item) => ({ ...item, id: item.escalationKey }));
  const rows = (report?.rows || []).map((row) => ({ ...row, id: row.key }));

  return (
    <>
      <PageHeader
        title="Request turnaround"
        subtitle="How long each request waits at each step, and the requests that are past their target time. Overdue requests are escalated to you automatically every hour."
        actions={(
          <div className="toolbar is-flush">
            <Button variant="secondary" onClick={load} disabled={loading || checking}>Refresh</Button>
            <Button loading={checking} onClick={escalate} disabled={loading || checking}>{checking ? 'Checking…' : 'Check for overdue requests'}</Button>
          </div>
        )}
      />

      {error && <Alert kind="error">{error}</Alert>}
      {loading && !report && <PageLoader>Loading turnaround tracker…</PageLoader>}

      {!error && report && summary && (
        <>
          <StatGrid
            items={[
              { label: 'Steps completed', value: summary.completed },
              { label: 'Completed within target', value: summary.withinTarget == null ? '—' : `${summary.withinTarget}%` },
              { label: 'Waiting now', value: summary.pending },
              { label: 'Past their target', value: summary.overdue },
              { label: 'Escalated', value: summary.escalated },
            ]}
          />

          <Card title={`Overdue requests (${overdue.length})`}>
            {loading && <Alert>Refreshing…</Alert>}
            <Table columns={overdueColumns} rows={overdue} label="Requests past their target time"
                   empty="No request is past its target time." />
          </Card>

          <Card title="Waiting time by request type and step">
            <p className="text-muted mt-0">Measured from when a request reached a step to when it left it. Requests still waiting are counted under Waiting now.</p>
            <Table columns={stepColumns} rows={rows} label="Waiting time by request type and step" />
          </Card>
        </>
      )}
    </>
  );
}
