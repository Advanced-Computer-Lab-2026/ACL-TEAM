import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader, Card, Alert, Field, Button, Table, Badge } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { DECISION_TONE, SETTLEMENT_TONE, egp, day, hoursText } from '../../shared/extraHoursFormat';

// Req 84 - Coordinator: view all extra-hours requests and their details.
// Req 85 - Coordinator: search extra-hours requests using a student ID.

// The request code opens the full details (req 84).
const columns = [
  {
    key: 'code', header: 'Request',
    render: (r) => (
      <>
        <Link className="text-nowrap" to={`/coordinator/extra-hours-requests/${r._id}`}>{r.code}</Link><br />
        <span className="text-muted text-small text-nowrap">{r.term ? `${r.term.name} ${r.term.academicYear}` : '—'}</span>
      </>
    ),
  },
  {
    key: 'student', header: 'Student',
    render: (r) => (r.student ? <>{r.student.fullName}<br /><span className="text-muted text-small text-nowrap">{r.student.studentId}</span></> : '—'),
  },
  { key: 'advisor', header: 'Requesting Advisor', render: (r) => r.advisor?.fullName || '—' },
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
      </>
    ),
  },
  { key: 'submittedAt', header: 'Submitted', render: (r) => <span className="text-nowrap">{day(r.submittedAt)}</span> },
];

export default function ExtraHoursRequests() {
  const [search, setSearch] = useState('');
  const [applied, setApplied] = useState(''); // the search the table currently shows
  const [requests, setRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [fieldError, setFieldError] = useState('');

  const load = async (value) => {
    setLoading(true);
    setError('');
    setFieldError('');
    try {
      const { data } = await api.get('/extra-hours-requests', { params: value ? { search: value } : {} });
      setRequests(data.requests);
      setApplied(value);
    } catch (err) {
      const message = err.response?.data?.errors?.search;
      if (message) setFieldError(message);
      else setError(getErrorMessage(err, 'Could not load extra-hours requests'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(''); }, []);

  const submit = (event) => {
    event.preventDefault();
    load(search.trim());
  };
  const clear = () => {
    setSearch('');
    load('');
  };

  return (
    <>
      <PageHeader title="Extra-hours requests" subtitle="Requests from Advisors for extra credit hours, with their eligibility checks and itemized cost." />

      <Card title="Search">
        <form onSubmit={submit} role="search">
          <div className="toolbar align-start">
            <Field name="search" label="Student ID" value={search} className="input-md" inputMode="numeric"
                   placeholder="For example 61-12345" error={fieldError}
                   hint="Part of an ID works too. Separate several IDs with commas."
                   onChange={(event) => setSearch(event.target.value)} />
          </div>
          <div className="toolbar">
            <Button type="submit" disabled={loading}>Search</Button>
            <Button variant="secondary" onClick={clear} disabled={loading || (!search && !applied)}>Clear</Button>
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
                {applied && <> for student ID <span className="text-nowrap">{applied}</span></>}
              </span>
            </p>
            <Table columns={columns} rows={requests}
                   empty={applied ? `No extra-hours requests match student ID ${applied}.` : 'No extra-hours requests have been submitted yet.'} />
          </>
        )}
      </Card>
    </>
  );
}
