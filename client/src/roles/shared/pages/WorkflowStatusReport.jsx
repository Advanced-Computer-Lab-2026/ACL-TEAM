import { useCallback, useEffect, useState } from 'react';
import {
  Alert, Button, Card, Field, FilterPanel, PageHeader, PageLoader, StatGrid, Table, WorkflowBadge,
} from '../../../ui';
import api, { getErrorMessage } from '../../../api';

const emptyFilters = { semester: '', studentType: '' };

const columns = [
  {
    key: 'status',
    header: 'Workflow status',
    render: (row) => <WorkflowBadge status={row.status} />,
  },
  {
    key: 'count',
    header: 'Students',
    render: (row) => <strong>{row.count}</strong>,
  },
  {
    key: 'advisingCount',
    header: 'Advising students',
    render: (row) => row.advisingCount,
  },
  {
    key: 'normalCount',
    header: 'Normal students',
    render: (row) => row.normalCount,
  },
  {
    key: 'percentage',
    header: 'Share',
    render: (row) => `${row.percentage}%`,
  },
];

export default function WorkflowStatusReport() {
  const [draftFilters, setDraftFilters] = useState(emptyFilters);
  const [filters, setFilters] = useState(emptyFilters);
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (activeFilters) => {
    setLoading(true);
    setError('');
    try {
      const params = Object.fromEntries(
        Object.entries(activeFilters).filter(([, value]) => String(value).trim())
      );
      const { data } = await api.get('/pending-work/workflow-report', { params });
      setReport(data);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load the workflow status report.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load(filters);
  }, [filters, load]);

  const applyFilters = (event) => {
    event.preventDefault();
    setFilters({ ...draftFilters });
  };

  const clearFilters = () => {
    setDraftFilters({ ...emptyFilters });
    setFilters({ ...emptyFilters });
  };

  const activeCount = Object.values(filters).filter(Boolean).length;
  const semesters = report?.filterOptions?.semesters || [];
  const studentTypes = report?.filterOptions?.studentTypes || ['Advising Student', 'Normal Student'];
  const summary = report?.summary;
  const rows = (report?.rows || []).map((row) => ({ ...row, id: row.status }));

  return (
    <>
      <PageHeader
        title="Workflow status report"
        subtitle="System-wide count of students in each workflow status, filterable by semester and student type."
        actions={<Button variant="secondary" onClick={() => load(filters)} disabled={loading}>Refresh</Button>}
      />

      <FilterPanel activeCount={activeCount}>
        <form onSubmit={applyFilters}>
          <div className="form-grid">
            <Field
              label="Semester"
              as="select"
              name="semester"
              value={draftFilters.semester}
              onChange={(e) => setDraftFilters((cur) => ({ ...cur, semester: e.target.value }))}
            >
              <option value="">All semesters</option>
              {semesters.map((sem) => (
                <option key={sem} value={String(sem)}>Semester {sem}</option>
              ))}
            </Field>
            <Field
              label="Student type"
              as="select"
              name="studentType"
              value={draftFilters.studentType}
              onChange={(e) => setDraftFilters((cur) => ({ ...cur, studentType: e.target.value }))}
            >
              <option value="">All student types</option>
              {studentTypes.map((type) => (
                <option key={type} value={type}>{type}</option>
              ))}
            </Field>
          </div>
          <div className="toolbar">
            <Button type="submit">Apply filters</Button>
            <Button variant="danger" onClick={clearFilters}>Clear filters</Button>
          </div>
        </form>
      </FilterPanel>

      {error && <Alert kind="error">{error}</Alert>}
      {loading && !report && <PageLoader>Loading workflow status report…</PageLoader>}

      {!error && report && summary && (
        <>
          <StatGrid
            items={[
              { label: 'Total students', value: summary.totalStudents },
              { label: 'Workflow statuses', value: summary.distinctStatuses },
              { label: 'Advising students', value: summary.advisingStudents },
              { label: 'Normal students', value: summary.normalStudents },
            ]}
          />

          <Card title="Students by workflow status">
            {loading && <Alert>Refreshing report…</Alert>}
            <Table
              columns={columns}
              rows={rows}
              empty="No students match the selected filters."
            />
          </Card>
        </>
      )}
    </>
  );
}
