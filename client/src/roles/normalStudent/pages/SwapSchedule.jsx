import { useEffect, useState } from 'react';
import { Alert, Badge, Button, Card, ConfirmDialog, EmptyState, PageHeader, formatDeadline, formatDateTime, PageLoader } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import WeeklySchedule from '../../shared/components/WeeklySchedule';
import { useToast } from '../../../feedback/ToastContext';

const STATUS_TONE = { Open: 'warning', Completed: 'success', Expired: 'danger' };

// Reqs 35–39: request an exchange, accept another student's request, retain history.
export default function SwapSchedule() {
  const [data, setData] = useState(null);
  const [requests, setRequests] = useState([]);
  const [history, setHistory] = useState([]);
  const [desired, setDesired] = useState([]);
  const [error, setError] = useState('');
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [withdrawing, setWithdrawing] = useState(null);
  async function load() {
    // History remains available even if a student no longer has an eligible schedule.
    const results = await Promise.allSettled([api.get('/schedule-swaps/eligible'), api.get('/schedule-swaps/requests'), api.get('/schedule-swaps/history')]);
    if (results[0].status === 'fulfilled') setData(results[0].value.data);
    else { setData(null); setError(getErrorMessage(results[0].reason, 'Could not load swap options')); }
    if (results[1].status === 'fulfilled') setRequests(results[1].value.data.requests); else { setRequests([]); setError(getErrorMessage(results[1].reason, 'Could not load eligible requests')); }
    if (results[2].status === 'fulfilled') setHistory(results[2].value.data.requests); else setError(getErrorMessage(results[2].reason, 'Could not load request history'));
  }
  useEffect(() => { load(); }, []);
  async function act(work) {
    setBusy(true); setError('');
    try { const result = await work(); toast.success(result.data.message); setDesired([]); await load(); }
    catch (err) { toast.error(getErrorMessage(err, 'Could not update swap request')); await load(); }
    finally { setConfirm(null); setWithdrawing(null); setBusy(false); }
  }
  const open = history.some((r) => r.canWithdraw);
  return <>
    <PageHeader title="Swap schedule" subtitle="Exchange your complete processed timetable with another eligible student." />
    {error && <Alert kind="error">{error}</Alert>}
    {!data && !error && <PageLoader>Loading swap options…</PageLoader>}
    {data && !data.term && <EmptyState>No active academic term.</EmptyState>}
    {data?.current && <Card title={`Your current group: ${data.current.groupName}`}>
      <Alert>Your current group and timetable come from your processed schedule and cannot be edited here.</Alert>
      <WeeklySchedule courses={data.current.courses} />
    </Card>}
    {data?.term && <Card title="Open a swap request">
      <p>Deadline: {formatDeadline(data.term.swapDeadline)}. You may have one open request.</p>
      {!data.canSubmit ? <Alert>The swap deadline has passed.</Alert> : open ? <Alert>You already have an open request. Withdraw it before submitting another.</Alert> : <>
        <fieldset disabled={busy}><legend>Select one or more desired groups</legend>
          {data.groups.map((g) => <div key={g.id}><label><input type="checkbox" checked={desired.includes(g.id)} onChange={(e) => setDesired(e.target.checked ? [...desired, g.id] : desired.filter((x) => x !== g.id))} /> {g.name}</label>
            {g.courses?.length > 0 && <details><summary>Preview {g.name} timetable</summary><WeeklySchedule courses={g.courses} /></details>}
          </div>)}
          {!data.groups.length && <EmptyState>No other eligible groups.</EmptyState>}
        </fieldset>
        <Button disabled={busy || !desired.length} onClick={() => act(() => api.post('/schedule-swaps', { desiredGroupIds: desired }))}>Submit swap request</Button>
      </>}
    </Card>}
    <Card title="Open requests you can complete">
      {!requests.length && <EmptyState>No eligible open swap requests.</EmptyState>}
      {requests.map((r) => <section key={r.id} className="card-section">
        <h3>Move to {r.sourceGroupName}</h3>
        <p>Desired groups: {r.desiredGroups.map((g) => g.name).join(', ')}. Requester identity is private.</p>
        <WeeklySchedule courses={r.courses} />
        <Button disabled={busy} onClick={() => setConfirm(r)}>Complete this exchange</Button>
      </section>)}
    </Card>
    <Card title="My swap history">
      {!history.length && <EmptyState>No submitted or completed swap requests.</EmptyState>}
      {history.map((r) => <section key={r.id} className="card-section">
        <h3>{r.sourceGroupName} <Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge></h3>
        <p>Desired groups: {r.desiredGroups.join(', ')}{r.destinationGroupName && ` · Exchanged with: ${r.destinationGroupName}`}</p>
        <p>{r.term?.name} {r.term?.academicYear} · Submitted {formatDateTime(r.createdAt)}</p>
        {r.canWithdraw && <Button variant="danger" disabled={busy} onClick={() => setWithdrawing(r)}>Withdraw request</Button>}
      </section>)}
    </Card>
    <ConfirmDialog open={Boolean(confirm)} title="Exchange both complete schedules?" message={`You will move into ${confirm?.sourceGroupName}. The other student will receive your current timetable. Your registered subjects stay the same. Any open request of yours will be withdrawn.`} confirmLabel="Complete exchange" confirmVariant="primary" busy={busy} onCancel={() => setConfirm(null)} onConfirm={() => act(() => api.patch(`/schedule-swaps/${confirm.id}/complete`))} />
    <ConfirmDialog open={Boolean(withdrawing)} title="Withdraw this swap request?" message="Other students will no longer be able to complete it. You can open a new request before the deadline." confirmLabel="Withdraw request" busy={busy} onCancel={() => setWithdrawing(null)} onConfirm={() => act(() => api.patch(`/schedule-swaps/${withdrawing.id}/withdraw`))} />
  </>;
}
