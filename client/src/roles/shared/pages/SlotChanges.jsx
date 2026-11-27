import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import api, { getErrorMessage } from '../../../api';
import { useAuth } from '../../../context/AuthContext';
import { Alert, Badge, Button, Card, ConfirmDialog, EmptyState, Field, MenuIcon, PageHeader, Table, ExpandableSearch, FilterPanel, formatDeadline, formatDateTime, PageLoader } from '../../../ui';
import { useToast } from '../../../feedback/ToastContext';

const STATUS_TONE = { Pending: 'warning', Approved: 'success', Rejected: 'danger' };

const blankFilters = { search: '', status: '', advisor: '', course: '', from: '', to: '' };

// A session on one line, with its day and time picked out: the part staff compare first.
const SlotLine = ({ slot }) => <span className="slot-change-slot">{slot.type} · Group {slot.groupNumber} · <strong>{slot.day} {slot.startTime}–{slot.endTime}</strong> · {slot.room}</span>;

function SessionSlot({ label, slot }) {
  return <div className="slot-change-session">
    <span className="slot-change-session-label">{label}</span>
    {slot ? <SlotLine slot={slot} /> : <strong>Not recorded</strong>}
  </div>;
}

// Reqs 40–48: students pick the replacement on My schedule (older requests have none); assigned staff
// approve that session or, for an older request, select the exact replacement.
export default function SlotChanges() {
  const { user } = useAuth();
  const student = user?.role === 'Advising Student';
  const [rows, setRows] = useState([]);
  const [advisors, setAdvisors] = useState([]);
  const [context, setContext] = useState(null);
  const [filters, setFilters] = useState(blankFilters);
  const [detail, setDetail] = useState(null);
  // The request whose details are open under its row (set while they load, too).
  const [openId, setOpenId] = useState(null);
  const detailHeading = useRef(null);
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
    setBusy(true); setError(''); setDetail(null); setOpenId(null);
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
    try { const result = await work(); toast.success(result.data.message); setDetail(null); setOpenId(null); setReplacement(''); setResponseNote(''); await load(); }
    catch (err) { toast.error(getErrorMessage(err, 'Could not update request')); }
    finally { setConfirm(null); setBusy(false); }
  }
  // Move focus into the details once they load, so keyboard and screen-reader users land on them,
  // and scroll the panel into view, keeping its row visible under the sticky header when it fits.
  useEffect(() => {
    const heading = detailHeading.current;
    if (!detail || !heading) return;
    heading.focus({ preventScroll: true });
    const panel = heading.closest('tr').getBoundingClientRect();
    const row = heading.closest('tr').previousElementSibling.getBoundingClientRect();
    const top = document.querySelector('.app-header')?.getBoundingClientRect().bottom ?? 0;
    if (panel.bottom > innerHeight) window.scrollBy(0, Math.min(panel.bottom - innerHeight + 16, row.top - top - 16));
  }, [detail]);
  function closeDetail() {
    const id = openId;
    setDetail(null); setOpenId(null);
    requestAnimationFrame(() => document.querySelector(`button[data-request="${CSS.escape(id || '')}"]`)?.focus());
  }
  async function open(row) {
    if (openId === row._id) { closeDetail(); return; }
    setError(''); setDetail(null); setOpenId(row._id); setReplacement(''); setResponseNote(''); setBusy(true);
    try {
      const { data } = await api.get(`/schedules/slot-change-requests/${row._id}`);
      setDetail(data);
      // A request for one session can only approve that session, so choose it already.
      const requested = data.request.requestedSlot && data.alternatives.find((s) => s.id === String(data.request.requestedSlot) && s.available);
      if (requested) setReplacement(requested.id);
    }
    catch (err) { setOpenId(null); setError(getErrorMessage(err, 'Could not load request details')); }
    finally { setBusy(false); }
  }
  function renderDetail(row) {
    if (openId !== row._id) return null;
    if (!detail) return <p className="slot-change-detail text-muted" role="status">Loading request…</p>;
    const { request } = detail;
    const target = request.replacementSlotSnapshot || request.requestedSlotSnapshot;
    const pending = !student && request.status === 'Pending';
    return <section className="slot-change-detail" aria-label={`Request details for ${request.courseCode}`}>
      <div className="slot-change-detail-head">
        <h3 tabIndex={-1} ref={detailHeading}>{request.courseCode} · {request.slotType}</h3>
        <Badge tone={STATUS_TONE[request.status]}>{request.status}</Badge>
        {!student && <span className="text-muted">{detail.student.fullName} · {detail.student.studentId}</span>}
      </div>
      <div className="slot-change-move">
        <SessionSlot label="Current session" slot={request.currentSlotSnapshot} />
        {target && <><MenuIcon name="chevron" />
          <SessionSlot label={request.replacementSlotSnapshot ? 'Approved replacement' : 'Requested session'} slot={target} /></>}
      </div>
      <dl className="slot-change-notes">
        <div><dt>{student ? 'Your note' : 'Student’s note'}</dt><dd>{request.reason || 'No note'}</dd></div>
        <div><dt>Response</dt><dd>{request.responseNote || 'No response yet'}</dd></div>
      </dl>
      {detail.unavailableReason && <Alert kind="warning">{detail.unavailableReason}</Alert>}
      {pending && <>
        {!detail.alternatives.length ? <EmptyState>No replacement sessions available.</EmptyState>
          : <fieldset className="choice-group"><legend>{request.requestedSlot ? 'Session the student requested' : 'Compare replacement sessions'}</legend>
            <div className="choice-grid is-compact">{detail.alternatives.map((s) => <label key={s.id} className={`choice${replacement === s.id ? ' is-selected' : ''}${s.available ? '' : ' is-disabled'}`}>
              <input type="radio" name="replacement" value={s.id} checked={replacement === s.id} disabled={!s.available || busy} onChange={() => setReplacement(s.id)} />
              <span className="choice-text"><SlotLine slot={s} />
                <span className="choice-hint">{s.remainingSeats} {s.remainingSeats === 1 ? 'seat' : 'seats'} remaining. {s.clashes.length ? `Clashes: ${s.clashes.join('; ')}` : 'No timetable clashes.'}</span></span>
            </label>)}</div>
          </fieldset>}
        <Field name="response-note" label="Response note (optional)" as="textarea" rows={3} maxLength={1000} value={responseNote} onChange={(e) => setResponseNote(e.target.value)} />
      </>}
      {pending && <div className="toolbar is-flush">
        <Button disabled={busy || !replacement || Boolean(detail.unavailableReason)} onClick={() => act(() => api.patch(`/schedules/slot-change-requests/${detail.request._id}/decision`, { decision: 'Approved', replacementSlotId: replacement, responseNote }))}>Approve replacement</Button>
        <Button variant="danger" disabled={busy} onClick={() => setConfirm({ title: 'Reject this slot-change request?', message: 'The student keeps the current session and is notified of your response note.', confirmLabel: 'Reject request', run: () => api.patch(`/schedules/slot-change-requests/${detail.request._id}/decision`, { decision: 'Rejected', responseNote }) })}>Reject request</Button>
      </div>}
    </section>;
  }
  return <>
    <PageHeader title="Slot-change requests" subtitle={student ? 'The slot changes you asked for on your schedule, and your advisor’s response' : 'Review requests and compare replacement sessions before deciding'} />
    {error && <Alert kind="error">{error}</Alert>}
    {loading && <PageLoader>Loading requests…</PageLoader>}
    {student && context && <Card title="Request a slot change">
      {!context.canRequest ? <Alert>{context.unavailableReason}</Alert> : <p className="m-0">
        Open <Link to="/advising-student/schedule">My schedule</Link>, choose Request a slot change, then select the session you want to change.
        The groups that fit your timetable appear on the schedule. Deadline: {formatDeadline(context.deadline)}.
      </p>}
    </Card>}
    {!student && <>
      <ExpandableSearch name="request-search" label="Student ID, name or course code" placeholder="Student ID, student name or course code" value={filters.search}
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
        <Button variant="danger" disabled={busy} onClick={async () => { setFilters(blankFilters); setDetail(null); setOpenId(null); setBusy(true); setError(''); try { await load(blankFilters); } catch (err) { setError(getErrorMessage(err, 'Could not refresh requests')); } finally { setBusy(false); } }}>Clear filters</Button>
      </form>
      </FilterPanel>
    </>}
    {!loading && !(error && !rows.length) && <>
      {student ? <h2 className="section-title">My requests</h2>
        : rows.length > 0 && <p className="result-count" role="status"><strong>{rows.length} {rows.length === 1 ? 'request' : 'requests'}</strong>
          <span className="text-muted">· {rows.filter((r) => r.status === 'Pending').length} pending</span></p>}
      <Table rows={rows.map((r) => ({ ...r, id: r._id }))} empty="No slot-change requests found." tableClassName="slot-change-table" renderDetail={renderDetail} columns={[
        ...(!student ? [{ key: 'student', header: 'Student', render: (r) => r.student?.fullName }, { key: 'advisor', header: 'Advisor', render: (r) => r.advisor?.fullName || 'Unassigned' }] : []),
        { key: 'courseCode', header: 'Course' }, { key: 'slotType', header: 'Component' },
        { key: 'status', header: 'Status', render: (r) => <Badge tone={STATUS_TONE[r.status]}>{r.status}</Badge> },
        { key: 'submittedAt', header: 'Submitted', render: (r) => formatDateTime(r.submittedAt) },
        { key: 'responseNote', header: 'Response', render: (r) => r.responseNote || <span className="text-muted">—</span> },
        { key: 'actions', header: 'Actions', align: 'end', render: (r) => <div className="slot-change-row-actions"><Button variant="secondary" disabled={busy} data-request={r._id} aria-expanded={openId === r._id} onClick={() => open(r)}>{openId === r._id ? 'Hide details' : 'Details'}</Button>{student && r.status === 'Pending' && <Button variant="danger" disabled={busy} onClick={() => setConfirm({ title: 'Withdraw this slot-change request?', message: `Your request for ${r.courseCode} (${r.slotType}) will be withdrawn. Your assigned session stays as it is.`, confirmLabel: 'Withdraw request', run: () => api.patch(`/schedules/slot-change-requests/${r._id}/withdraw`) })}>Withdraw</Button>}</div> },
      ]} />
    </>}
    <ConfirmDialog open={Boolean(confirm)} title={confirm?.title} message={confirm?.message} confirmLabel={confirm?.confirmLabel} busy={busy} onCancel={() => setConfirm(null)} onConfirm={() => act(confirm.run)} />
  </>;
}
