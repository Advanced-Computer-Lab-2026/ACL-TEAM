import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Card, Alert, Field, Button, Table, Badge, PageHeader, ExpandableSearch, FilterPanel, formatDate, PageLoader } from '../../../ui';
import api, { getErrorMessage } from '../../../api';

// Req 110 - Coordinator: view all submitted graduation plans and their statuses.
// Req 111 - filter them by status, Advisor and submission date (private drafts never appear).
// Req 112 - search them by student ID or the Advisor's name or GUC email.
// Req 113: open a submitted plan to accept or reject it; Pending work also supports review.

const EMPTY = { search: '', status: '', advisor: '', from: '', to: '' };
const STATUS_TONE = { Submitted: 'warning', Accepted: 'success' };
const planPath = (plan) => `/coordinator/students/${plan.student._id}/graduation-plan`;

const columns = [
  {
    key: 'student', header: 'Student',
    render: (p) => (
      <>
        <Link to={planPath(p)} onClick={(event) => event.stopPropagation()}>{p.student.fullName}</Link><br />
        <span className="text-muted text-small text-nowrap">{p.student.studentId}</span>
      </>
    ),
  },
  {
    key: 'advisor', header: 'Advisor',
    render: (p) => (p.advisor ? <>{p.advisor.fullName}<br /><span className="text-muted text-small">{p.advisor.email}</span></> : '—'),
  },
  { key: 'status', header: 'Status', render: (p) => <Badge tone={STATUS_TONE[p.status]}>{p.status}</Badge> },
  { key: 'submittedAt', header: 'Submitted', render: (p) => <span className="text-nowrap">{formatDate(p.submittedAt)}</span> },
  { key: 'response', header: 'Coordinator response', render: (p) => p.coordinatorDecision?.responseNote || '—' },
];

export default function GraduationPlans() {
  const navigate = useNavigate();
  const [filters, setFilters] = useState(EMPTY);
  const [applied, setApplied] = useState(EMPTY); // what the table currently shows
  const [plans, setPlans] = useState([]);
  const [advisors, setAdvisors] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = async (next) => {
    setLoading(true);
    setError('');
    try {
      const params = Object.fromEntries(Object.entries(next).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value));
      const { data } = await api.get('/graduation-plans', { params });
      setPlans(data.plans);
      setAdvisors(data.advisors || []);
      setApplied(next);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load graduation plans'));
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
  const reset = () => {
    setFilters(EMPTY);
    load(EMPTY);
  };
  const active = Object.values(applied).some(Boolean);
  const activeFilters = Object.entries(applied).filter(([key, value]) => key !== 'search' && value).length;
  const runSearch = () => load({ ...applied, search: filters.search });
  const clearSearch = () => {
    setFilters((current) => ({ ...current, search: '' }));
    if (applied.search) load({ ...applied, search: '' });
  };

  return (
    <>
      <PageHeader title="Graduation plans" subtitle="Plans Advisors have submitted for your decision, and the ones you accepted." />
      <ExpandableSearch label="Search plans" name="search" value={filters.search}
                        placeholder="Student ID, Advisor name or GUC email"
                        onChange={onChange} onSubmit={runSearch} onClear={clearSearch} />
      <FilterPanel activeCount={activeFilters}>
        <form onSubmit={apply}>
          <div className="form-grid">
            <Field as="select" name="status" label="Status" value={filters.status} onChange={onChange}>
              <option value="">Any status</option>
              <option value="Submitted">Submitted</option>
              <option value="Accepted">Accepted</option>
            </Field>
            <Field as="select" name="advisor" label="Advisor" value={filters.advisor} onChange={onChange}>
              <option value="">Any Advisor</option>
              {advisors.map((advisor) => <option key={advisor._id} value={advisor._id}>{advisor.fullName}</option>)}
            </Field>
            <Field type="date" name="from" label="Submitted from" value={filters.from} onChange={onChange} />
            <Field type="date" name="to" label="Submitted to" value={filters.to} onChange={onChange} />
          </div>
          <div className="toolbar">
            <Button type="submit" disabled={loading}>Apply filters</Button>
            <Button variant="danger" onClick={reset} disabled={loading || !active}>Clear filters</Button>
          </div>
        </form>
      </FilterPanel>

      <Card title="Plans">
        {loading ? (
          (plans.length ? <Alert>Loading graduation plans…</Alert> : <PageLoader>Loading graduation plans…</PageLoader>)
        ) : error ? (
          <>
            <Alert kind="error">{error}</Alert>
            <div className="mt-3"><Button variant="secondary" onClick={() => load(applied)}>Try again</Button></div>
          </>
        ) : (
          <>
            <p className="result-count text-muted">
              <span>
                {plans.length} plan{plans.length === 1 ? '' : 's'}
                {active && (plans.length === 1 ? ' matches' : ' match')}
                {active && ' the current search and filters'}
              </span>
            </p>
            {/* Clicking a row (or Enter on a focused row) opens the plan; the student's name is a real link too. */}
            <Table columns={columns} rows={plans} onRowClick={(p) => navigate(planPath(p))}
                   empty={active ? 'No graduation plans match the current search and filters.' : 'No graduation plans have been submitted yet.'} />
          </>
        )}
      </Card>
    </>
  );
}
