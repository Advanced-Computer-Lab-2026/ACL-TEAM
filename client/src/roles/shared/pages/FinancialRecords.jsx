import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { PageHeader, Card, Alert, Field, Button, Table, Badge, ExpandableSearch, FilterPanel, StatGrid, formatDate, PageLoader } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../feedback/ToastContext';
import { ROLE_PATHS } from '../../roleConfig';

// Reqs 98-100, 127 - Coordinator, Administrator (Member 6): list, search, filter and export
// extra-hours financial records. Selecting a record opens its details (req 101), where it can
// be refunded or cancelled (req 102).

const EMPTY = { search: '', option: '', status: '', dateFrom: '', dateTo: '' };

const STATUS_TONE = {
  Paid: 'success', Outstanding: 'warning', Pending: 'warning', Failed: 'danger', Refunded: 'neutral', Cancelled: 'neutral',
};
const egp = (n) => `${Number(n).toLocaleString('en-US')} EGP`;
const day = formatDate;
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
// The summary tiles: money owed, received, returned and written off.
const LEDGER = ['Outstanding', 'Paid', 'Refunded', 'Cancelled'];
const LIST_LIMIT = 500; // the server returns at most this many records

const columns = [
  {
    key: 'student', header: 'Student',
    render: (r) => (r.student ? <><strong>{r.student.fullName}</strong><br /><span className="text-muted">{r.student.studentId}</span></> : '—'),
  },
  { key: 'requestCode', header: 'Request' },
  { key: 'amount', header: 'Amount', align: 'end', render: (r) => egp(r.amount) },
  {
    key: 'option', header: 'Settlement',
    render: (r) => (r.option === 'Pay now' ? `Pay now · ${r.method}` : <>Next installment<br /><span className="text-muted">{r.installment}</span></>),
  },
  { key: 'reference', header: 'Reference' },
  { key: 'date', header: 'Date', render: (r) => day(r.relevantDate) },
  {
    key: 'status', header: 'Status',
    render: (r) => (
      <div className="status-cell">
        <Badge tone={STATUS_TONE[r.status] || 'neutral'}>{r.status}</Badge>
        {r.reversalRequested && <span className="status-cell-note">{r.reversalRequested} requested</span>}
      </div>
    ),
  },
];
const rowLabel = (r) => `Open ${r.reference}, ${r.student?.fullName || 'no student'}, ${egp(r.amount)}, ${r.status}`;

export default function FinancialRecords() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const toast = useToast();
  // The search and filters last applied are kept for this browser tab, so coming back from a
  // record shows the same list.
  const storageKey = `financial-records:${user.role}`;
  const [exporting, setExporting] = useState(false);
  const [filters, setFilters] = useState(() => {
    try { return { ...EMPTY, ...JSON.parse(sessionStorage.getItem(storageKey)) }; } catch { return EMPTY; }
  });
  const [records, setRecords] = useState([]);
  const [options, setOptions] = useState({ options: [], statuses: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [applied, setApplied] = useState(EMPTY); // what the table currently shows

  const load = async (values) => {
    setLoading(true);
    setError('');
    setFieldErrors({});
    try {
      const params = Object.fromEntries(Object.entries(values).filter(([, v]) => v));
      const { data } = await api.get('/financial-records', { params });
      setRecords(data.records);
      setOptions(data.filterOptions);
      setApplied(values);
      sessionStorage.setItem(storageKey, JSON.stringify(values));
    } catch (err) {
      // Never leave rows on screen that do not match what was asked for.
      const errors = err.response?.data?.errors || {};
      setRecords([]);
      setFieldErrors(errors);
      setError(Object.keys(errors).length
        ? `These filters could not be applied. ${Object.values(errors).join(' ')}`
        : getErrorMessage(err, 'Could not load financial records'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(filters); }, []);

  const onChange = (e) => setFilters((f) => ({ ...f, [e.target.name]: e.target.value }));
  const apply = (e) => {
    e.preventDefault();
    // Checked here so the filters dialog stays open with the error next to the date.
    if (filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo) {
      setFieldErrors({ dateTo: 'The end date must be on or after the start date' });
      return;
    }
    load(filters);
  };
  const clear = () => { setFilters(EMPTY); load(EMPTY); };
  // Choosing a summary tile filters by its status; choosing it again shows every status.
  const pickStatus = (status) => {
    const next = { ...applied, status: applied.status === status ? '' : status };
    setFilters((f) => ({ ...f, status: next.status }));
    load(next);
  };
  const active = Object.values(applied).some(Boolean);
  const open = (record) => navigate(`${ROLE_PATHS[user.role]}/financial-records/${record._id}`);

  // Req 127: downloads exactly the records on screen (the search and filters last applied)
  const exportCsv = async () => {
    setExporting(true);
    try {
      const params = Object.fromEntries(Object.entries(applied).filter(([, v]) => v));
      const { data, headers } = await api.get('/financial-records/export', { params, responseType: 'blob' });
      const name = /filename="([^"]+)"/.exec(headers['content-disposition'] || '')?.[1] || 'financial-records.csv';
      const url = URL.createObjectURL(data);
      const link = Object.assign(document.createElement('a'), { href: url, download: name });
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      toast.success(`Exported ${records.length} record${records.length === 1 ? '' : 's'} to ${name}`);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not export the financial records'));
    } finally {
      setExporting(false);
    }
  };

  const waiting = records.filter((r) => r.reversalRequested);
  const activeFilters = Object.entries(applied).filter(([key, value]) => key !== 'search' && value).length;
  // The search runs with the filters already applied, and closing it clears only the search.
  const runSearch = () => load({ ...applied, search: filters.search });
  const clearSearch = () => {
    setFilters((f) => ({ ...f, search: '' }));
    if (applied.search) load({ ...applied, search: '' });
  };

  return (
    <>
      <PageHeader title="Financial records" subtitle="Extra-hours payments and deferred charges." />

      <ExpandableSearch label="Search" name="search" value={filters.search} onChange={onChange}
                        onSubmit={runSearch} onClear={clearSearch} error={fieldErrors.search}
                        placeholder="Student ID, request ID, transaction or deferred-charge reference"
                        hint="Separate several with commas" />
      <FilterPanel activeCount={activeFilters}>
        <form onSubmit={apply} noValidate>
          <div className="toolbar align-start">
            <Field as="select" name="option" label="Settlement option" value={filters.option} onChange={onChange} error={fieldErrors.option}>
              <option value="">All options</option>
              {options.options.map((o) => <option key={o} value={o}>{o}</option>)}
            </Field>
            <Field as="select" name="status" label="Status" value={filters.status} onChange={onChange} error={fieldErrors.status}>
              <option value="">All statuses</option>
              {options.statuses.map((s) => <option key={s} value={s}>{s}</option>)}
            </Field>
            <Field name="dateFrom" label="From" type="date" value={filters.dateFrom} onChange={onChange} error={fieldErrors.dateFrom}
                   max={filters.dateTo || undefined} />
            <Field name="dateTo" label="To" type="date" value={filters.dateTo} onChange={onChange} error={fieldErrors.dateTo}
                   min={filters.dateFrom || undefined} />
          </div>
          <div className="toolbar">
            <Button type="submit" disabled={loading}>Apply filters</Button>
            <Button variant="danger" onClick={clear} disabled={loading}>Clear filters</Button>
          </div>
        </form>
      </FilterPanel>

      {!error && (records.length > 0 || LEDGER.includes(applied.status)) && (
        <StatGrid label="Totals for the records shown" selected={applied.status} onSelect={pickStatus}
                  items={LEDGER.map((status) => {
                    const rows = records.filter((r) => r.status === status);
                    return { key: status, label: status, value: egp(rows.reduce((sum, r) => sum + r.amount, 0)), detail: plural(rows.length, 'record') };
                  })} />
      )}

      <Card title="Records">
        {error && (
          <Alert kind="error">
            <div className="toolbar align-center is-flush finrec-list-bar">
              <span>{error}</span>
              <Button variant="secondary" onClick={() => load(applied)} disabled={loading}>Try again</Button>
            </div>
          </Alert>
        )}
        {!error && waiting.length > 0 && (
          <Alert kind="warning">
            {waiting.length === 1 ? '1 record has' : `${waiting.length} records have`} a student&apos;s refund or cancellation
            request waiting for a decision: {waiting.map((r) => r.reference).join(', ')}.
          </Alert>
        )}
        {!error && (
          <div className="toolbar align-center finrec-list-bar">
            <p className="result-count text-muted mt-0 mb-0" aria-live="polite">
              {!loading && records.length > 0 && (
                <>
                  {plural(records.length, 'record')}
                  {active && (records.length === 1 ? ' matches' : ' match')}{active && ' the current search and filters'}
                  {records.length >= LIST_LIMIT ? `, showing the newest ${LIST_LIMIT}. Narrow the search to see older ones.` : '. Select a record to open it.'}
                </>
              )}
            </p>
            {!loading && records.length > 0 && (
              <Button loading={exporting} variant="secondary" onClick={exportCsv} disabled={exporting}>
                {exporting ? 'Exporting…' : 'Export CSV'}
              </Button>
            )}
          </div>
        )}
        {loading ? (
          (records.length ? <Alert>Loading financial records…</Alert> : <PageLoader>Loading financial records…</PageLoader>)
        ) : !error && (
          <Table columns={columns} rows={records} onRowClick={open} rowLabel={rowLabel}
                 label="Financial records" className="finrec-table"
                 empty={active ? (
                   <div className="finrec-empty">
                     No financial records match the current search and filters.
                     <Button variant="danger" onClick={clear}>Clear search and filters</Button>
                   </div>
                 ) : 'No extra-hours financial records yet.'} />
        )}
      </Card>
    </>
  );
}
