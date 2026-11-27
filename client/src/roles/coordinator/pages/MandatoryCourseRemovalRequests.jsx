import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PageHeader, Alert, Field, Button, Table, Badge, ExpandableSearch, FilterPanel, formatDate, PageLoader } from '../../../ui';
import api from '../../../api';

const STATUS_TONE = { Pending: 'warning', Approved: 'success', Rejected: 'danger' };
const requestPath = (request) => `/coordinator/mandatory-course-removal-requests/${request._id}`;

// The student's name opens the request; the whole row is clickable too.
const columns = [
  { key: 'student', header: 'Student', render: (request) => <><Link to={requestPath(request)} onClick={(event) => event.stopPropagation()}>{request.student?.fullName || 'Open request'}</Link>{request.student && <><br /><span className="text-muted text-small text-nowrap">{request.student.studentId}</span></>}</> },
  { key: 'advisor', header: 'Advisor', render: (request) => request.advisor ? <>{request.advisor.fullName}</> : '—' },
  { key: 'courseCode', header: 'Course', render: (request) => request.course ? <><strong className="text-nowrap">{request.course.code}</strong><br /><span className="text-muted text-small">{request.course.name}</span></> : request.courseCode },
  { key: 'status', header: 'Status', render: (request) => <Badge tone={STATUS_TONE[request.status]}>{request.status}</Badge> },
  { key: 'submittedAt', header: 'Submitted', render: (request) => formatDate(request.submittedAt) },
];

export default function MandatoryCourseRemovalRequests() {
  const navigate = useNavigate();
  const [requests, setRequests] = useState([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [advisor, setAdvisor] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [advisors, setAdvisors] = useState([]);
  const [statuses, setStatuses] = useState([]);

  // overrides: values to use instead of the current state (state updates are not visible until the next render).
  const load = (overrides = {}) => {
    setLoading(true);
    setError('');
    const values = { search, advisor, status, dateFrom, dateTo, ...overrides };
    const params = Object.fromEntries(Object.entries(values).filter(([, value]) => value));
    api.get('/mandatory-course-removal-requests', { params })
      .then(({ data }) => {
        setRequests(data.requests || []);
        setAdvisors(data.filterOptions?.advisors || []);
        setStatuses(data.filterOptions?.statuses || []);
      })
      .catch((err) => setError(err.response?.data?.message || 'Could not load requests'))
      .finally(() => setLoading(false));
  };

  useEffect(() => { load(); }, []);

  const applyFilters = (event) => {
    event.preventDefault();
    load();
  };

  // Clears the filters; the search bar keeps its own value until it is closed.
  const clearFilters = () => {
    setStatus('');
    setAdvisor('');
    setDateFrom('');
    setDateTo('');
    load({ status: '', advisor: '', dateFrom: '', dateTo: '' });
  };

  const clearSearch = () => {
    if (!search) return;
    setSearch('');
    load({ search: '' });
  };

  return (
    <>
      <PageHeader title="Mandatory-course removal requests" subtitle="Requests from advisors to drop a mandatory course from a student’s plan" />
      <ExpandableSearch label="Search" name="search" value={search} onChange={(event) => setSearch(event.target.value)}
                        onSubmit={() => load()} onClear={clearSearch} placeholder="Student ID, course code, advisor name" />
      <FilterPanel activeCount={[advisor, status, dateFrom, dateTo].filter(Boolean).length}>
        <form onSubmit={applyFilters}>
          <div className="advisor-student-filter-fields">
            <Field as="select" label="Advisor" name="advisor" value={advisor} onChange={(event) => setAdvisor(event.target.value)}>
              <option value="">All advisors</option>
              {advisors.map((person) => <option key={person._id} value={person._id}>{person.fullName}</option>)}
            </Field>
            <Field as="select" label="Status" name="status" value={status} onChange={(event) => setStatus(event.target.value)}>
              <option value="">All statuses</option>
              {statuses.map((item) => <option key={item} value={item}>{item}</option>)}
            </Field>
            <Field label="Submitted from" name="dateFrom" as="input" type="date" value={dateFrom} onChange={(event) => setDateFrom(event.target.value)} />
            <Field label="Submitted to" name="dateTo" as="input" type="date" value={dateTo} onChange={(event) => setDateTo(event.target.value)} />
          </div>
          <div className="toolbar">
            <Button type="submit">Apply filters</Button>
            <Button variant="danger" type="button" onClick={clearFilters}>Clear filters</Button>
          </div>
        </form>
      </FilterPanel>
      {error && <Alert kind="error">{error}</Alert>}
      {loading ? <PageLoader>Loading requests…</PageLoader> : error && !requests.length ? null : <>
        {requests.length > 0 && <p className="result-count" role="status"><strong>{requests.length} {requests.length === 1 ? 'request' : 'requests'}</strong>
          <span className="text-muted">· {requests.filter((request) => request.status === 'Pending').length} pending</span></p>}
        <Table columns={columns} rows={requests} onRowClick={(request) => navigate(requestPath(request))} empty="No mandatory-course removal requests match the current filters." />
      </>}
    </>
  );
}
