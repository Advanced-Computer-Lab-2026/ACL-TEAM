import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader, Card, Alert, Field, Button, Table } from '../../../ui';
import api from '../../../api';

const columns = [
  { key: 'student', header: 'Student', render: (request) => request.student ? <><strong>{request.student.fullName}</strong><br />{request.student.studentId}</> : '—' },
  { key: 'advisor', header: 'Advisor', render: (request) => request.advisor ? <>{request.advisor.fullName}</> : '—' },
  { key: 'courseCode', header: 'Course', render: (request) => request.course ? `${request.course.code} · ${request.course.name}` : request.courseCode },
  { key: 'status', header: 'Status', render: (request) => request.status },
  { key: 'submittedAt', header: 'Submitted', render: (request) => request.submittedAt ? new Date(request.submittedAt).toLocaleDateString() : '—' },
  { key: 'actions', header: 'Action', render: (request) => <Link className="btn btn-secondary" to={`/coordinator/mandatory-course-removal-requests/${request._id}`}>Open</Link> },
];

export default function MandatoryCourseRemovalRequests() {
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

  const load = () => {
    setLoading(true);
    setError('');
    const params = {};
    if (search) params.search = search;
    if (advisor) params.advisor = advisor;
    if (status) params.status = status;
    if (dateFrom) params.dateFrom = dateFrom;
    if (dateTo) params.dateTo = dateTo;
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

  const clearFilters = () => {
    setSearch('');
    setStatus('');
    setAdvisor('');
    setDateFrom('');
    setDateTo('');
    setTimeout(() => load(), 0);
  };

  return (
    <>
      <PageHeader title="Mandatory-course removal requests" subtitle="Review and decide on requested removals." />
      <Card title="Search and filters">
        <form onSubmit={applyFilters}>
          <div className="advisor-student-filter-fields">
            <Field label="Search" name="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Student ID, course code, advisor name" />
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
            <Button type="submit">Apply</Button>
            <Button variant="secondary" type="button" onClick={clearFilters}>Clear</Button>
          </div>
        </form>
      </Card>
      <Card title={`Requests (${requests.length})`}>
        {error && <Alert kind="error">{error}</Alert>}
        {loading ? <Alert>Loading requests…</Alert> : error && !requests.length ? null : <Table columns={columns} rows={requests} empty="No mandatory-course removal requests match the current filters." />}
      </Card>
    </>
  );
}
