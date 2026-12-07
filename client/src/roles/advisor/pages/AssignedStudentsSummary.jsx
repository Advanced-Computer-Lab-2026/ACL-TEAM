import { useNavigate } from 'react-router-dom';
import {
  Alert, Badge, Button, Card, PageHeader, PageLoader, StatGrid, StudentName, Table, WorkflowBadge,
} from '../../../ui';
import api from '../../../api';
import useApiData from '../../../hooks/useApiData';

const DETAILS_PATH = '/advisor/students';

const loadSummary = () => api.get('/advisor-students/summary').then(({ data }) => data);

const standingTone = (standing) => (standing === 'Probation' ? 'warning' : 'success');

const columns = [
  {
    key: 'fullName',
    header: 'Student',
    render: (student) => (
      <StudentName to={`${DETAILS_PATH}/${student._id}`} email={student.email} ariaLabel={`Open details for ${student.fullName}`}>
        <strong>{student.fullName}</strong>
      </StudentName>
    ),
  },
  { key: 'studentId', header: 'Student ID', render: (student) => <span className="nowrap">{student.studentId || '—'}</span> },
  {
    key: 'academicStanding',
    header: 'Academic standing',
    render: (student) => (
      <Badge tone={standingTone(student.academicStanding)}>
        {student.academicStanding || '—'}
      </Badge>
    ),
  },
  {
    key: 'currentSemester',
    header: 'Current semester',
    render: (student) => (student.currentSemester != null ? `Semester ${student.currentSemester}` : '—'),
  },
  {
    key: 'gpa',
    header: 'GPA',
    render: (student) => (student.gpa != null ? Number(student.gpa).toFixed(1) : '—'),
  },
  {
    key: 'workflowStatus',
    header: 'Workflow status',
    render: (student) => <WorkflowBadge status={student.workflowStatus} />,
  },
  {
    key: 'pendingTasks',
    header: 'Pending advising tasks',
    render: (student) => {
      if (student.pendingTasks?.length) {
        return (
          <ul className="list-compact m-0">
            {student.pendingTasks.map((task, idx) => (
              <li key={`${task.type}-${idx}`}>
                <strong>{task.label}</strong>
                {task.description ? ` — ${task.description}` : ''}
              </li>
            ))}
          </ul>
        );
      }
      if (student.blockingStep) return <span>{student.blockingStep}</span>;
      return <span className="text-muted">No pending tasks</span>;
    },
  },
];

export default function AssignedStudentsSummary() {
  const navigate = useNavigate();
  const { data, loading, error, reload } = useApiData(
    loadSummary,
    'Could not load the summary of your assigned students.'
  );

  const summary = data?.summary;
  const students = data?.students || [];

  return (
    <>
      <PageHeader
        title="Assigned students summary"
        subtitle="Overview of your assigned advising students, their academic standing, current semester, GPA, and pending advising tasks."
        actions={<Button variant="secondary" onClick={reload} disabled={loading}>Refresh</Button>}
      />

      {loading && <PageLoader>Loading assigned students summary…</PageLoader>}
      {error && <Alert kind="error">{error}</Alert>}

      {!loading && !error && summary && (
        <>
          <StatGrid
            items={[
              { label: 'Assigned students', value: summary.totalAssigned },
              { label: 'On probation', value: summary.onProbation },
              { label: 'Students with pending tasks', value: summary.withPendingTasks },
              { label: 'Total pending tasks', value: summary.totalPendingTasks },
            ]}
          />

          <Card title={`My assigned students (${students.length})`}>
            <Table
              columns={columns}
              rows={students}
              onRowClick={(student) => navigate(`${DETAILS_PATH}/${student._id}`)}
              empty="You do not have any advising students assigned yet."
            />
          </Card>
        </>
      )}
    </>
  );
}
