import { Link } from 'react-router-dom';
import {
  Alert, Badge, Button, Card, PageHeader, PageLoader, StatGrid, Table,
} from '../../../ui';
import api from '../../../api';
import useApiData from '../../../hooks/useApiData';

const loadComparison = () => api.get('/graduation-plans/me/comparison').then(({ data }) => data);

const addedColumns = [
  { key: 'code', header: 'Course code', render: (c) => <span className="nowrap">{c.code}</span> },
  { key: 'name', header: 'Course name' },
  { key: 'creditHours', header: 'Credits' },
  { key: 'plannedTerm', header: 'Planned term', render: (c) => c.plannedTerm || '—' },
  { key: 'status', header: 'Change', render: () => <Badge tone="success">Added</Badge> },
];

const removedColumns = [
  { key: 'code', header: 'Course code', render: (c) => <span className="nowrap">{c.code}</span> },
  { key: 'name', header: 'Course name' },
  { key: 'creditHours', header: 'Credits' },
  { key: 'status', header: 'Change', render: () => <Badge tone="danger">Removed</Badge> },
  { key: 'note', header: 'Reason', render: (c) => c.note || '—' },
];

const remainingColumns = [
  { key: 'code', header: 'Course code', render: (c) => <span className="nowrap">{c.code}</span> },
  { key: 'name', header: 'Course name' },
  { key: 'creditHours', header: 'Credits' },
  {
    key: 'status',
    header: 'Status',
    render: (c) => (
      <Badge tone={c.status === 'Unassigned' || c.status === 'Not yet planned' ? 'warning' : 'info'}>
        {c.status}
      </Badge>
    ),
  },
  { key: 'note', header: 'Details', render: (c) => c.note || '—' },
];

const currentColumns = [
  { key: 'code', header: 'Course code', render: (c) => <span className="nowrap">{c.code}</span> },
  { key: 'name', header: 'Course name' },
  { key: 'creditHours', header: 'Credits' },
  { key: 'source', header: 'Source' },
];

export default function StudyPlanComparison() {
  const { data, loading, error, reload } = useApiData(
    loadComparison,
    'Could not compare your current study plan with your graduation plan.'
  );

  const summary = data?.summary;

  return (
    <>
      <PageHeader
        title="Study plan comparison"
        subtitle="Compare your current study plan with your proposed graduation plan, highlighting added, removed, and remaining courses."
        meta={data?.planStatus && <Badge tone={data.planStatus === 'Accepted' ? 'success' : 'info'}>Plan: {data.planStatus}</Badge>}
        actions={(
          <div className="toolbar is-flush">
            <Link className="btn btn-secondary" to="/advising-student/graduation-plan">View graduation plan</Link>
            <Button variant="secondary" onClick={reload} disabled={loading}>Refresh</Button>
          </div>
        )}
      />

      {loading && <PageLoader>Loading study plan comparison…</PageLoader>}
      {error && <Alert kind="error">{error}</Alert>}

      {!loading && !error && data && (
        <>
          {!data.hasPlan && (
            <Alert kind="warning">
              No proposed graduation plan has been created for you yet. Your current study plan and remaining required courses are shown below.
            </Alert>
          )}

          {summary && (
            <StatGrid
              items={[
                { label: 'Added courses', value: summary.addedCount },
                { label: 'Removed courses', value: summary.removedCount },
                { label: 'Remaining courses', value: summary.remainingCount },
                { label: 'Current study plan', value: summary.currentCount },
              ]}
            />
          )}

          <Card title={`Added courses in proposed graduation plan (${data.addedCourses.length})`}>
            <Table
              columns={addedColumns}
              rows={data.addedCourses.map((c) => ({ ...c, id: c.code }))}
              empty="No newly added courses in the proposed graduation plan."
            />
          </Card>

          <Card title={`Removed or substituted courses (${data.removedCourses.length})`}>
            <Table
              columns={removedColumns}
              rows={data.removedCourses.map((c) => ({ ...c, id: c.code }))}
              empty="No courses were removed or substituted."
            />
          </Card>

          <Card title={`Remaining courses to graduate (${data.remainingCourses.length})`}>
            <Table
              columns={remainingColumns}
              rows={data.remainingCourses.map((c) => ({ ...c, id: c.code }))}
              empty="No remaining required courses."
            />
          </Card>

          <Card title={`Current study plan (${data.currentStudyPlan.length})`}>
            <Table
              columns={currentColumns}
              rows={data.currentStudyPlan.map((c) => ({ ...c, id: c.code }))}
              empty="No courses in your current study plan."
            />
          </Card>
        </>
      )}
    </>
  );
}
