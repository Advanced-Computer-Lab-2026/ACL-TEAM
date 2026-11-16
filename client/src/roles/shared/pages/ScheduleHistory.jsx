import { useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { PageHeader, Card, Field, Button, Badge, Alert, MenuIcon, ExpandableSearch, FilterPanel } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { useAuth } from '../../../context/AuthContext';
import { ROLE_PATHS } from '../../roleConfig';

const dateTime = new Intl.DateTimeFormat('en-GB', {
  dateStyle: 'medium', timeStyle: 'medium', timeZone: 'UTC',
});

// Req 123: read-only, shared by Coordinator and Administrator.
export default function ScheduleHistory() {
  const { studentId } = useParams();
  const { user } = useAuth();
  const base = ROLE_PATHS[user.role];
  const [params, setParams] = useSearchParams();
  const query = params.toString();
  const from = params.get('from') || '';
  const to = params.get('to') || '';
  const dateError = from && to && from > to ? 'Enter a valid date range: the from date must be on or before the to date.' : '';
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState('');
  const [exported, setExported] = useState(false);
  const exportRequest = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    exportRequest.current?.abort();
    exportRequest.current = null;
    setExporting(false);
    setLoading(true); setError(''); setData(null); setExportError(''); setExported(false);
    if (dateError) {
      setLoading(false);
      return () => { controller.abort(); exportRequest.current?.abort(); };
    }
    const timer = setTimeout(async () => {
      try {
        const path = studentId ? `/schedule-history/student/${encodeURIComponent(studentId)}` : '/schedule-history';
        const response = await api.get(path, { params: new URLSearchParams(query), signal: controller.signal });
        if (!controller.signal.aborted) setData({ ...response.data, queryKey: query, studentKey: studentId || '' });
      } catch (err) {
        if (!controller.signal.aborted) setError(getErrorMessage(err, 'Could not load schedule history'));
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); exportRequest.current?.abort(); };
  }, [studentId, query, refresh, dateError]);

  function updateFilter(key, value) {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value); else next.delete(key);
    if (key !== 'page') next.delete('page');
    setParams(next, { replace: key !== 'page' });
  }
  async function exportHistory() {
    if (exportRequest.current || exporting || loading || dateError || !data?.total || data.queryKey !== query || data.studentKey !== (studentId || '')) return;
    const controller = new AbortController();
    exportRequest.current = controller;
    setExporting(true); setExportError(''); setExported(false);
    try {
      const filters = new URLSearchParams(query);
      filters.delete('page');
      const path = studentId ? `/schedule-history/student/${encodeURIComponent(studentId)}/export` : '/schedule-history/export';
      const response = await api.get(path, { params: filters, responseType: 'blob', signal: controller.signal });
      if (controller.signal.aborted) return;
      const url = URL.createObjectURL(response.data);
      const anchor = document.createElement('a');
      anchor.href = url;
      const scope = data.student?.studentId || 'all-students';
      anchor.download = `schedule-history-${scope}-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(anchor); anchor.click(); anchor.remove();
      URL.revokeObjectURL(url);
      setExported(true);
    } catch (err) {
      if (controller.signal.aborted) return;
      if (err.response?.data instanceof Blob) {
        try { err.response.data = JSON.parse(await err.response.data.text()); } catch { /* Use the fallback for non-JSON failures. */ }
      }
      if (controller.signal.aborted) return;
      setExportError(getErrorMessage(err, 'Could not export schedule history. Please try again.'));
    } finally {
      if (exportRequest.current === controller && !controller.signal.aborted) { exportRequest.current = null; setExporting(false); }
    }
  }
  const student = data?.student;
  const first = data?.total ? (data.page - 1) * data.pageSize + 1 : 0;
  const last = data ? Math.min(data.page * data.pageSize, data.total) : 0;
  return (
    <>
      <PageHeader title="Schedule history"
        subtitle={studentId ? student ? `${student.fullName} · ${student.studentId}` : 'Selected advising student'
          : 'Processing and reopening activity across all advising students.'}
        actions={<div className="toolbar is-flush">
          {studentId && <Link className="btn btn-secondary" to={`${base}/students/${studentId}`}>Back to student</Link>}
          {studentId && <Link className="btn btn-secondary" to={`${base}/schedule-history`}>All schedule history</Link>}
          <Button variant="secondary" disabled={loading || exporting} onClick={() => setRefresh((value) => value + 1)}>Refresh history</Button>
        </div>} />
      <Card>
        <div className="schedule-history-intro">
          <MenuIcon name="history" />
          <div><h2>Automatically recorded activity</h2>
            <p className="text-muted mb-0">Each processing creates a new schedule version. Reopening records the version being revised and the reason.</p>
          </div>
        </div>
        <ExpandableSearch label="Search history" name="history-search" placeholder="Student ID or staff details"
          disabled={exporting} autoComplete="off" maxLength={200}
          hint="Search by student ID, staff full name or GUC email."
          value={params.get('search') || ''} onChange={(event) => updateFilter('search', event.target.value)}
          onClear={() => updateFilter('search', '')} />
        <FilterPanel activeCount={['action', 'from', 'to'].filter((key) => params.get(key)).length}>
        <div className="schedule-history-filters">
          <Field as="select" name="history-action" label="Action" value={params.get('action') || ''}
            disabled={exporting}
            onChange={(event) => updateFilter('action', event.target.value)}>
            <option value="">All actions</option><option value="processed">Processed</option><option value="reopened">Reopened</option>
          </Field>
          <Field name="history-from" label="From date (UTC)" type="date" value={from}
            disabled={exporting}
            max={to || undefined} aria-invalid={dateError ? true : undefined} aria-describedby={dateError ? 'history-range-error' : undefined}
            onChange={(event) => updateFilter('from', event.target.value)} />
          <Field name="history-to" label="To date (UTC)" type="date" value={to}
            disabled={exporting}
            min={from || undefined} aria-invalid={dateError ? true : undefined} aria-describedby={dateError ? 'history-range-error' : undefined}
            onChange={(event) => updateFilter('to', event.target.value)} />
        </div>
        {dateError && <p className="field-error" id="history-range-error" role="alert">{dateError}</p>}
        <div className="toolbar is-flush">
          <Button variant="secondary" disabled={exporting || !query} onClick={() => setParams({})}>Clear filters</Button>
          <span className="text-muted text-small">Newest first · All times in UTC</span>
        </div>
        </FilterPanel>
      </Card>
      {loading && <Alert>Loading schedule history…</Alert>}
      {error && <Alert kind="error">{error} Use Refresh history to try again.</Alert>}
      {data && <Card title="Activity log">
        <div className="schedule-history-results-bar">
          <p className="text-muted" role="status">{data.total ? `${first}–${last} of ${data.total} recorded actions` : '0 recorded actions'}</p>
          <div className="schedule-history-export">
            <Button onClick={exportHistory} disabled={loading || !data.total || data.queryKey !== query || data.studentKey !== (studentId || '')}
              aria-disabled={exporting} aria-busy={exporting} aria-describedby="history-export-help">{exporting ? 'Preparing export…' : 'Export CSV'}</Button>
            <p className="field-hint" id="history-export-help">Exports all matching records across every page.</p>
          </div>
        </div>
        {exportError && <Alert kind="error">{exportError}</Alert>}
        {exported && <p className="text-muted text-small" role="status">CSV download started.</p>}
        {data.entries.length ? <table className="schedule-history-table" aria-label="Schedule processing history">
          <thead><tr><th scope="col">Student</th><th scope="col">Action / version</th><th scope="col">Staff member</th>
            <th scope="col">Date and time (UTC)</th><th scope="col">Reopening reason</th></tr></thead>
          <tbody>{data.entries.map((entry) => <tr key={entry._id}>
            <td data-label="Student"><Link to={`${base}/students/${entry.student}/schedule-history`}>{entry.studentName || 'Student'}</Link>
              <span className="schedule-history-secondary">{entry.studentId || 'ID not recorded'}</span></td>
            <td data-label="Action / version"><Badge tone={entry.action === 'processed' ? 'success' : 'warning'}>
              {entry.action === 'processed' ? 'Processed' : 'Reopened'}</Badge>
              <span className="schedule-history-secondary">{entry.scheduleVersion ? `Version ${entry.scheduleVersion}` : 'Version not recorded'}</span></td>
            <td data-label="Staff member"><strong>{entry.staff?.fullName || 'Staff details unavailable'}</strong>
              <span className="schedule-history-secondary">{entry.staff?.email || 'Email not recorded'}</span>
              <span className="schedule-history-secondary">{entry.staff?.role || 'Role not recorded'}</span>
              {entry.legacy && <span className="schedule-history-legacy">Earlier record · current account details</span>}</td>
            <td data-label="Date and time (UTC)"><time dateTime={entry.occurredAt}>{dateTime.format(new Date(entry.occurredAt))}</time></td>
            <td data-label="Reopening reason" className="schedule-history-reason">{entry.action === 'reopened'
              ? entry.reason || 'Reason not recorded in earlier event' : 'Not applicable'}</td>
          </tr>)}</tbody>
        </table> : <div className="schedule-history-empty"><MenuIcon name="history" />
          <h3>{query ? 'No activity matches these filters' : 'No schedule activity yet'}</h3>
          <p className="text-muted">{query ? 'Try another search or clear the filters.' : 'Processing and reopening actions will appear here automatically.'}</p>
        </div>}
        {data.total > data.pageSize && <nav className="toolbar schedule-history-pagination" aria-label="History pagination">
          <Button variant="secondary" disabled={exporting || data.page <= 1} onClick={() => updateFilter('page', String(data.page - 1))}>Previous page</Button>
          <span>Page {data.page} of {Math.ceil(data.total / data.pageSize)}</span>
          <Button variant="secondary" disabled={exporting || last >= data.total} onClick={() => updateFilter('page', String(data.page + 1))}>Next page</Button>
        </nav>}
      </Card>}
    </>
  );
}
