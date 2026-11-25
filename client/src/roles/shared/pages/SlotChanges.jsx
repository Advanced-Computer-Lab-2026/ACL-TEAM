import { useEffect, useState } from 'react';
import api, { getErrorMessage } from '../../../api';
import { useAuth } from '../../../context/AuthContext';
import { Alert, Badge, Button, Card, ConfirmDialog, EmptyState, Field, PageHeader, Table, ExpandableSearch, FilterPanel, formatDeadline, formatDateTime } from '../../../ui';
import { useToast } from '../../../feedback/ToastContext';

const STATUS_TONE = { Pending: 'warning', Approved: 'success', Rejected: 'danger' };

const slotLabel = (s) => s ? `${s.type} · Group ${s.groupNumber} · ${s.day} ${s.startTime}–${s.endTime} · ${s.room}` : 'Not recorded';
const blankFilters = { search: '', status: '', advisor: '', course: '', from: '', to: '' };

// Reqs 40–48: students ask; assigned staff select the exact replacement.
export default function SlotChanges() {
  const { user } = useAuth();
  const student = user?.role === 'Advising Student';
  const [rows, setRows] = useState([]);
  const [advisors, setAdvisors] = useState([]);
  const [context, setContext] = useState(null);
  const [filters, setFilters] = useState(blankFilters);
  const [selection, setSelection] = useState('');
  const [preferenceNote, setPreferenceNote] = useState('');
  const [detail, setDetail] = useState(null);
  const [replacement, setReplacement] = useState('');
  const [responseNote, setResponseNote] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();
  // A destructive action waiting for confirmation: { title, message, confirmLabel, run }.
  const [confirm, setConfirm] = useState(null);
  // Search and Apply filters both reload the list with the given values.
  async function search(values) {
    setBusy(true); setError(''); setDetail(null);
    try { await load(values); } catch (err) { setError(getErrorMessage(err, 'Could not filter requests')); } finally { setBusy(false); }
  }
  async function load(currentFilters = filters) {
    const { data } = await api.get('/schedules/slot-change-requests', { params: currentFilters });
    setRows(data.requests); setAdvisors(data.advisors);
    if (student) setContext((await api.get('/schedules/slot-change-context')).data);
  }
  useEffect(() => {
    let alive = true;
    Promise.all([api.get('/schedules/slot-change-requests'), student ? api.get('/schedules/slot-change-context') : Promise.resolve(null)])
      .then(([list, ctx]) => { if (alive) { setRows(list.data.requests); setAdvisors(list.data.advisors); setContext(ctx?.data); } })
      .catch((err) => { if (alive) setError(getErrorMessage(err, 'Could not load requests')); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [student]);
  async function act(work) {
    setBusy(true); setError('');
    try { const result = await work(); toast.success(result.data.message); setDetail(null); setReplacement(''); setResponseNote(''); await load(); }
    catch (err) { toast.error(getErrorMessage(err, 'Could not update request')); }
    finally { setConfirm(null); setBusy(false); }
  }
  async function open(row) {
    setError(''); setDetail(null); setReplacement(''); setResponseNote(''); setBusy(true);
    try { setDetail((await api.get(`/schedules/slot-change-requests/${row._id}`)).data); }
    catch (err) { setError(getErrorMessage(err, 'Could not load request details')); }
    finally { setBusy(false); }
  }
  const options = (context?.courses || []).flatMap((course) => course.slots.map((slot) => ({ course, slot, value: `${course.code}|${slot.id}` })));
  return <>
    <PageHeader title="Slot-change requests" subtitle={student ? 'Ask for a change to one assigned session. Your advisor chooses the replacement.' : 'Review requests and compare replacement sessions before deciding.'} />
    {error && <Alert kind="error">{error}</Alert>}
    {loading && <Alert>Loading requests…</Alert>}
    {student && context && <Card title="Request a slot change">
      {!context.canRequest ? <Alert>{context.unavailableReason}</Alert> : <form onSubmit={(event) => {
        event.preventDefault(); const selected = options.find((o) => o.value === selection);
        if (selected) act(async () => { const result = await api.post('/schedules/slot-change-requests', { courseCode: selected.course.code, currentSlotId: selected.slot.id, preferenceNote }); setSelection(''); setPreferenceNote(''); return result; });
      }}>
        <p>Schedule: {context.status}. Deadline: {formatDeadline(context.deadline)}.</p>
        <Field name="current-slot" label="Assigned course and session" as="select" required value={selection} onChange={(e) => setSelection(e.target.value)}>
          <option value="">Choose one assigned session</option>{options.map((o) => <option key={o.value} value={o.value}>{o.course.code} — {slotLabel(o.slot)}</option>)}
        </Field>
        <Field name="preference-note" label="Preference note (optional)" as="textarea" maxLength={1000} value={preferenceNote} onChange={(e) => setPreferenceNote(e.target.value)} hint="You may suggest a preferred group or day. This does not assign a replacement." />
        <Button type="submit" disabled={busy || !selection}>Submit request</Button>
      </form>}
    </Card>}
    {!student && <>
      <ExpandableSearch name="request-search" label="Student ID, name or course code" value={filters.search}
        onChange={(e) => setFilters({ ...filters, search: e.target.value })} onSubmit={() => search(filters)}
        onClear={() => { const next = { ...filters, search: '' }; setFilters(next); search(next); }} />
      <FilterPanel activeCount={Object.entries(filters).filter(([key, v]) => key !== 'search' && v).length}>
      <form onSubmit={(e) => { e.preventDefault(); search(filters); }}>
        <div className="form-grid">
          <Field name="request-status" label="Status" as="select" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}><option value="">All statuses</option>{['Pending', 'Approved', 'Rejected', 'Withdrawn'].map((s) => <option key={s}>{s}</option>)}</Field>
          <Field name="request-advisor" label="Advisor" as="select" value={filters.advisor} onChange={(e) => setFilters({ ...filters, advisor: e.target.value })}><option value="">All advisors</option>{advisors.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</Field>
          <Field name="request-course" label="Course code" value={filters.course} onChange={(e) => setFilters({ ...filters, course: e.target.value })} />
          <Field name="request-from" label="Submitted from" type="date" value={filters.from} onChange={(e) => setFilters({ ...filters, from: e.target.value })} />
          <Field name="request-to" label="Submitted through" type="date" value={filters.to} onChange={(e) => setFilters({ ...filters, to: e.target.value })} />
        </div><Button type="submit" disabled={busy}>Apply filters</Button>{' '}
        <Button variant="secondary" disabled={busy} onClick={async () => { setFilters(blankFilters); setDetail(null); setBusy(true); setError(''); try { await load(blankFilters); } catch (err) { setError(getErrorMessage(err, 'Could not refresh requests')); } finally { setBusy(false); } }}>Clear filters</Button>
      </form>
      </FilterPanel>
    </>}
    {detail && <Card title={`Request details — ${detail.request.courseCode}`}>
      <p>{!student && `${detail.student.fullName} (${detail.student.studentId}) · `}{detail.request.status}</p>
      <p><strong>Current session:</strong> {slotLabel(detail.request.currentSlotSnapshot)}</p>
      <p><strong>Preference:</strong> {detail.request.reason || 'No preference note'}</p>
      <p><strong>Response:</strong> {detail.request.responseNote || 'No response yet'}</p>
      {detail.request.replacementSlotSnapshot && <p><strong>Approved replacement:</strong> {slotLabel(detail.request.replacementSlotSnapshot)}</p>}
      {detail.unavailableReason && <Alert kind="warning">{detail.unavailableReason}</Alert>}
      {!student && detail.request.status === 'Pending' && <>
        {!detail.alternatives.length ? <EmptyState>No replacement sessions available.</EmptyState> : <fieldset><legend>Compare replacement sessions</legend>{detail.alternatives.map((s) => <div key={s.id} className="card-section">
          <label><input type="radio" name="replacement" value={s.id} checked={replacement === s.id} disabled={!s.available || busy} onChange={() => setReplacement(s.id)} /> {slotLabel(s)}</label>
          <p>{s.remainingSeats} seats remaining. {s.clashes.length ? `Clashes: ${s.clashes.join('; ')}` : 'No timetable clashes.'}</p>
        </div>)}</fieldset>}
        <Field name="response-note" label="Response note (optional)" as="textarea" maxLength={1000} value={responseNote} onChange={(e) => setResponseNote(e.target.value)} />
        <Button disabled={busy || !replacement || Boolean(detail.unavailableReason)} onClick={() => act(() => api.patch(`/schedules/slot-change-requests/${detail.request._id}/decision`, { decision: 'Approved', replacementSlotId: replacement, responseNote }))}>Approve replacement</Button>{' '}
        <Button variant="danger" disabled={busy} onClick={() => setConfirm({ title: 'Reject this slot-change request?', message: 'The student keeps the current session and is notified of your response note.', confirmLabel: 'Reject request', run: () => api.patch(`/schedules/slot-change-requests/${detail.request._id}/decision`, { decision: 'Rejected', responseNote }) })}>Reject request</Button>
      </>}
      <p><Button variant="secondary" onClick={() => setDetail(null)}>Close details</Button></p>
    </Card>}
    <Card title={student ? 'My requests' : 'Student requests'}>
      {!(error && !rows.length) && <Table rows={rows.map((r) => ({ ...r, id: r._id }))} empty="No slot-change requests found." columns={[
        ...(!student ? [{ key: 'student', header: 'Student', render: (r) => `${r.student?.fullName} (${r.student?.studentId})` }, { key: 'advisor', header: 'Advisor', render: (r) => r.advisor?.fullName || 'Unassigned' }] : []),
        { key: 'courseCode', header: 'Course' }, { key: 'slotType', header: 'Component' },
        { key: 'status', header: 'Status', render: (r) => <Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge> },
        { key: 'submittedAt', header: 'Submitted', render: (r) => formatDateTime(r.submittedAt) },
        { key: 'responseNote', header: 'Response', render: (r) => r.responseNote || '—' },
        { key: 'actions', header: 'Actions', render: (r) => <><Button variant="secondary" disabled={busy} onClick={() => open(r)}>Details</Button>{student && r.status === 'Pending' && <> <Button variant="danger" disabled={busy} onClick={() => setConfirm({ title: 'Withdraw this slot-change request?', message: `Your request for ${r.courseCode} (${r.slotType}) will be withdrawn. Your assigned session stays as it is.`, confirmLabel: 'Withdraw request', run: () => api.patch(`/schedules/slot-change-requests/${r._id}/withdraw`) })}>Withdraw</Button></>}</> },
      ]} />}
    </Card>
    <ConfirmDialog open={Boolean(confirm)} title={confirm?.title} message={confirm?.message} confirmLabel={confirm?.confirmLabel} busy={busy} onCancel={() => setConfirm(null)} onConfirm={() => act(confirm.run)} />
  </>;
}
