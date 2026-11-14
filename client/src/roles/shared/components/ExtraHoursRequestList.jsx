import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Card, Alert, Field, Button, Table, Badge } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { DECISION_TONE, SETTLEMENT_TONE, egp, day, hoursText } from '../extraHoursFormat';

// Extra-hours requests with a student-ID search (req 85) and filters (req 86). The Coordinator
// sees every request (req 84); the Advisor sees the requests they made (req 95). The server
// decides which requests each role gets; `basePath` is where a request code links to.

const EMPTY = { search: '', advisor: '', decision: '', settlementOption: '', settlementStatus: '' };

const columnsFor = (basePath, showAdvisor) => [
  {
    key: 'code', header: 'Request',
    render: (r) => (
      <>
        <Link className="text-nowrap" to={`${basePath}/${r._id}`}>{r.code}</Link><br />
        <span className="text-muted text-small text-nowrap">{r.term ? `${r.term.name} ${r.term.academicYear}` : '—'}</span>
      </>
    ),
  },
  {
    key: 'student', header: 'Student',
    render: (r) => (r.student ? <>{r.student.fullName}<br /><span className="text-muted text-small text-nowrap">{r.student.studentId}</span></> : '—'),
  },
  ...(showAdvisor ? [{ key: 'advisor', header: 'Requesting Advisor', render: (r) => r.advisor?.fullName || '—' }] : []),
  {
    key: 'items', header: 'Courses and hours',
    render: (r) => (
      <>
        {r.items.map((item) => <span key={item.code} className="text-nowrap">{item.code} · {hoursText(item.creditHours)}<br /></span>)}
        <span className="text-muted text-small text-nowrap">{hoursText(r.requestedHours)} in total</span>
      </>
    ),
  },
  { key: 'totalCost', header: 'Total cost', render: (r) => <span className="text-nowrap">{egp(r.totalCost)}</span> },
  { key: 'eligibility', header: 'Eligibility', render: (r) => (r.eligibility?.passed ? <Badge tone="success">Passed</Badge> : <Badge tone="danger">Not passed</Badge>) },
  {
    key: 'status', header: 'Decision and settlement',
    render: (r) => (
      <>
        <Badge tone={DECISION_TONE[r.decision.status] || 'neutral'}>{r.decision.status}</Badge><br />
        {r.settlement.status
          ? <Badge tone={SETTLEMENT_TONE[r.settlement.status] || 'neutral'}>{r.settlement.status}</Badge>
          : <span className="text-muted text-small">Settlement after approval</span>}
        {r.settlement.option && <><br /><span className="text-muted text-small text-nowrap">{r.settlement.option}</span></>}
      </>
    ),
  },
  { key: 'submittedAt', header: 'Submitted', render: (r) => <span className="text-nowrap">{day(r.submittedAt)}</span> },
];

export default function ExtraHoursRequestList({ basePath, showAdvisor = true }) {
  const [filters, setFilters] = useState(EMPTY);
  const [applied, setApplied] = useState(EMPTY); // what the table currently shows
  const [requests, setRequests] = useState([]);
  const [options, setOptions] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});

  const load = async (next) => {
    setLoading(true);
    setError('');
    setFieldErrors({});
    try {
      const params = Object.fromEntries(Object.entries(next).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value));
      const { data } = await api.get('/extra-hours-requests', { params });
      setRequests(data.requests);
      setOptions(data.filterOptions || null);
      setApplied(next);
    } catch (err) {
      const errors = err.response?.data?.errors;
      if (errors) setFieldErrors(errors);
      else setError(getErrorMessage(err, 'Could not load extra-hours requests'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(EMPTY); }, []);

  const onChange = (event) => setFilters((current) => ({ ...current, [event.target.name]: event.target.value }));
  const apply = (event) => {
    event.preventDefault();
    load(filters);
  };
  const clear = () => {
    setFilters(EMPTY);
    load(EMPTY);
  };
  const active = Object.values(applied).some(Boolean);
  const choices = (list = []) => list.map((value) => <option key={value} value={value}>{value}</option>);

  return (
    <>
      <Card title="Search and filters">
        <form onSubmit={apply} role="search">
          <Field name="search" label="Student ID" value={filters.search} className="input-md" inputMode="numeric"
                 placeholder="For example 61-12345" error={fieldErrors.search}
                 hint="Part of an ID works too. Separate several IDs with commas." onChange={onChange} />
          <div className="form-grid">
            {options?.advisors && (
              <Field as="select" name="advisor" label="Requesting Advisor" value={filters.advisor} onChange={onChange} error={fieldErrors.advisor}>
                <option value="">Any Advisor</option>
                {options.advisors.map((advisor) => <option key={advisor._id} value={advisor._id}>{advisor.fullName}</option>)}
              </Field>
            )}
            <Field as="select" name="decision" label="Coordinator decision" value={filters.decision} onChange={onChange} error={fieldErrors.decision}>
              <option value="">Any decision</option>
              {choices(options?.decisions)}
            </Field>
            <Field as="select" name="settlementOption" label="Settlement option" value={filters.settlementOption} onChange={onChange} error={fieldErrors.settlementOption}>
              <option value="">Any option</option>
              {choices(options?.settlementOptions)}
            </Field>
            <Field as="select" name="settlementStatus" label="Settlement status" value={filters.settlementStatus} onChange={onChange} error={fieldErrors.settlementStatus}>
              <option value="">Any status</option>
              {choices(options?.settlementStatuses)}
            </Field>
          </div>
          <div className="toolbar">
            <Button type="submit" disabled={loading}>Apply</Button>
            <Button variant="secondary" onClick={clear} disabled={loading || (!active && filters === EMPTY)}>Clear</Button>
          </div>
        </form>
      </Card>

      <Card title="Requests">
        {error && <Alert kind="error">{error}</Alert>}
        {loading ? (
          <Alert>Loading extra-hours requests…</Alert>
        ) : error ? null : (
          <>
            <p className="result-count text-muted">
              <span>
                {requests.length} request{requests.length === 1 ? '' : 's'}
                {active && (requests.length === 1 ? ' matches' : ' match')}
                {active && ' the current search and filters'}
              </span>
            </p>
            <Table columns={columnsFor(basePath, showAdvisor)} rows={requests}
                   empty={active ? 'No extra-hours requests match the current search and filters.' : 'No extra-hours requests have been submitted yet.'} />
          </>
        )}
      </Card>
    </>
  );
}
