import { useEffect, useState } from 'react';
import { PageHeader, Card, Alert, Field, Button, Table, Badge, ExpandableSearch, FilterPanel } from '../../../ui';
import api, { getErrorMessage } from '../../../api';

// Reqs 98, 99, 100 - Coordinator, Administrator (Member 6): list, search and filter
// extra-hours financial records (payments and deferred charges).

const EMPTY = { search: '', option: '', status: '', dateFrom: '', dateTo: '' };

const STATUS_TONE = {
  Paid: 'success', Outstanding: 'warning', Pending: 'warning', Failed: 'danger', Refunded: 'neutral', Cancelled: 'neutral',
};
const egp = (n) => `${Number(n).toLocaleString('en-US')} EGP`;
const day = (d) => (d ? new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');

const columns = [
  {
    key: 'student', header: 'Student',
    render: (r) => (r.student ? <><strong>{r.student.fullName}</strong><br /><span className="text-muted">{r.student.studentId}</span></> : '—'),
  },
  { key: 'requestCode', header: 'Request' },
  { key: 'amount', header: 'Amount', render: (r) => egp(r.amount) },
  {
    key: 'option', header: 'Settlement',
    render: (r) => (r.option === 'Pay now' ? `Pay now · ${r.method}` : <>Next installment<br /><span className="text-muted">{r.installment}</span></>),
  },
  { key: 'reference', header: 'Reference', render: (r) => <span className="text-small">{r.reference}</span> },
  { key: 'date', header: 'Date', render: (r) => day(r.relevantDate) },
  { key: 'status', header: 'Status', render: (r) => <Badge tone={STATUS_TONE[r.status] || 'neutral'}>{r.status}</Badge> },
];

export default function FinancialRecords() {
  const [filters, setFilters] = useState(EMPTY);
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
    } catch (err) {
      setFieldErrors(err.response?.data?.errors || {});
      setError(getErrorMessage(err, 'Could not load financial records'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(EMPTY); }, []);

  const onChange = (e) => setFilters((f) => ({ ...f, [e.target.name]: e.target.value }));
  const apply = (e) => { e.preventDefault(); load(filters); };
  const clear = () => { setFilters(EMPTY); load(EMPTY); };
  const active = Object.values(applied).some(Boolean);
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
        <form onSubmit={apply}>
          <div className="toolbar align-start">
            <Field as="select" name="option" label="Settlement option" value={filters.option} onChange={onChange} error={fieldErrors.option}>
              <option value="">All options</option>
              {options.options.map((o) => <option key={o} value={o}>{o}</option>)}
            </Field>
            <Field as="select" name="status" label="Status" value={filters.status} onChange={onChange} error={fieldErrors.status}>
              <option value="">All statuses</option>
              {options.statuses.map((s) => <option key={s} value={s}>{s}</option>)}
            </Field>
            <Field name="dateFrom" label="From" type="date" value={filters.dateFrom} onChange={onChange} error={fieldErrors.dateFrom} />
            <Field name="dateTo" label="To" type="date" value={filters.dateTo} onChange={onChange} error={fieldErrors.dateTo} />
          </div>
          <div className="toolbar">
            <Button type="submit" disabled={loading}>Apply</Button>
            <Button variant="secondary" onClick={clear} disabled={loading}>Clear</Button>
          </div>
        </form>
      </FilterPanel>

      <Card title="Records">
        {error && <Alert kind="error">{error}</Alert>}
        {loading ? (
          <Alert>Loading financial records…</Alert>
        ) : error && !records.length ? null : (
          <>
            <p className="result-count text-muted">
              {records.length} record{records.length === 1 ? '' : 's'}
              {active && (records.length === 1 ? ' matches' : ' match')}{active && ' the current search and filters'}
            </p>
            <Table columns={columns} rows={records}
                   empty={active ? 'No financial records match the current search and filters.' : 'No extra-hours financial records yet.'} />
          </>
        )}
      </Card>
    </>
  );
}
