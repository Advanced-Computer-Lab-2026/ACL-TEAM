import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Badge, Button, Card, ExpandableSearch, Field, FilterPanel, PageHeader, PageLoader, StatGrid, Table, formatDate,
} from '../../../ui';
import api, { getErrorMessage } from '../../../api';

const formatTime = (value) => (value
  ? new Date(value).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' })
  : '—');

const columns = [
  {
    key: 'date',
    header: 'Login date',
    render: (row) => <span className="nowrap">{formatDate(row.createdAt)}</span>,
  },
  {
    key: 'time',
    header: 'Login time',
    render: (row) => <span className="nowrap">{formatTime(row.createdAt)}</span>,
  },
  {
    key: 'email',
    header: 'User email',
    render: (row) => (
      <>
        <strong>{row.email}</strong>
        {row.userName && <><br /><span className="text-muted text-small">{row.userName}</span></>}
      </>
    ),
  },
  {
    key: 'role',
    header: 'Role',
    render: (row) => row.role || '—',
  },
  {
    key: 'success',
    header: 'Result',
    render: (row) => (
      <Badge tone={row.success ? 'success' : 'danger'}>
        {row.success ? 'Successful' : 'Unsuccessful'}
      </Badge>
    ),
  },
  {
    key: 'reason',
    header: 'Details',
    render: (row) => row.reason || '—',
  },
];

export default function LoginActivity() {
  const [draftSearch, setDraftSearch] = useState('');
  const [search, setSearch] = useState('');
  const [draftStatus, setDraftStatus] = useState('');
  const [status, setStatus] = useState('');
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (querySearch, queryStatus) => {
    setLoading(true);
    setError('');
    try {
      const params = {};
      if (querySearch) params.search = querySearch;
      if (queryStatus) params.status = queryStatus;
      const { data: res } = await api.get('/auth/login-activity', { params });
      setData(res);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load user login activity.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(search, status);
  }, [search, status, load]);

  const applyFilters = (event) => {
    event.preventDefault();
    setStatus(draftStatus);
  };

  const clearFilters = () => {
    setDraftStatus('');
    setStatus('');
  };

  const activities = data?.activities || [];
  const summary = data?.summary;

  return (
    <>
      <PageHeader
        title="Login activity"
        subtitle="Audit record of user login attempts, including date, time, user email, and whether each attempt succeeded or failed."
        actions={<Button variant="secondary" onClick={() => load(search, status)} disabled={loading}>Refresh</Button>}
      />

      <ExpandableSearch
        label="Search by email"
        name="loginActivitySearch"
        value={draftSearch}
        onChange={(e) => setDraftSearch(e.target.value)}
        onSubmit={() => setSearch(draftSearch.trim())}
        onClear={() => { setDraftSearch(''); setSearch(''); }}
        placeholder="e.g. admin@guc.edu.eg"
      />

      <FilterPanel activeCount={status ? 1 : 0}>
        <form onSubmit={applyFilters}>
          <Field
            label="Attempt result"
            as="select"
            name="status"
            value={draftStatus}
            onChange={(e) => setDraftStatus(e.target.value)}
          >
            <option value="">All attempts</option>
            <option value="success">Successful only</option>
            <option value="failed">Unsuccessful only</option>
          </Field>
          <div className="toolbar">
            <Button type="submit">Apply filters</Button>
            <Button variant="danger" onClick={clearFilters}>Clear filters</Button>
          </div>
        </form>
      </FilterPanel>

      {error && <Alert kind="error">{error}</Alert>}
      {loading && !data && <PageLoader>Loading login activity…</PageLoader>}

      {!error && data && summary && (
        <>
          <StatGrid
            items={[
              { label: 'Total login attempts', value: summary.total },
              { label: 'Successful', value: summary.successful },
              { label: 'Unsuccessful', value: summary.unsuccessful },
            ]}
          />

          <Card title={`Login attempts (${activities.length})`}>
            {loading && <Alert>Refreshing login activity…</Alert>}
            <Table
              columns={columns}
              rows={activities}
              empty="No login activity recorded yet."
            />
          </Card>
        </>
      )}
    </>
  );
}
