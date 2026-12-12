import { useNavigate } from 'react-router-dom';
import { Alert, Badge, Button, Card, PageHeader, PageLoader, StatGrid, StudentName, Table, formatDate } from '../../../ui';
import api from '../../../api';
import useApiData from '../../../hooks/useApiData';
import { useAuth } from '../../../context/AuthContext';
import { ROLE_PATHS } from '../../roleConfig';

// Probation early-warning list (Advisor: own assigned students; Coordinator: every student).
// Students whose recorded GPA, or the projection they saved in the GPA planner, is within 0.5 of
// the 3.7 probation line, closest first.

const loadWatchlist = () => api.get('/gpa-planner/watchlist').then(({ data }) => data);
const OUTLOOK_TONES = {
  'Expected to recover': 'success',
  'Expected to stay clear': 'success',
  'Expected to enter probation': 'danger',
  'Expected to stay on probation': 'warning',
};

export default function ProbationWatchlist() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const base = ROLE_PATHS[user.role];
  const isCoordinator = user.role === 'Coordinator';
  const { data, loading, error, reload } = useApiData(loadWatchlist, 'Could not load the probation watchlist.');
  const students = data?.students || [];
  const summary = data?.summary;
  const detailsPath = (student) => `${base}/students/${student._id}`;

  const columns = [
    {
      key: 'fullName',
      header: 'Student',
      render: (student) => (
        <StudentName to={detailsPath(student)} email={student.email} ariaLabel={`Open details for ${student.fullName}`}>
          <strong>{student.fullName}</strong>
        </StudentName>
      ),
    },
    { key: 'studentId', header: 'Student ID', render: (student) => <span className="nowrap">{student.studentId || '—'}</span> },
    { key: 'gpa', header: 'GPA', align: 'end', render: (student) => student.gpa.toFixed(1) },
    { key: 'status', header: 'Standing', render: (student) => <Badge tone={student.status === 'On probation' ? 'danger' : 'warning'}>{student.status}</Badge> },
    {
      key: 'distance',
      header: 'From the 3.7 line',
      render: (student) => (student.distance === 0 ? 'On the line' : `${student.distance.toFixed(1)} ${student.status === 'On probation' ? 'above' : 'below'}`),
    },
    { key: 'projectedGpa', header: 'Projected GPA', align: 'end', render: (student) => (student.projectedGpa == null ? '—' : student.projectedGpa.toFixed(1)) },
    {
      key: 'outlook',
      header: 'Outlook',
      render: (student) => (student.projectedGpa == null
        ? <span className="text-muted">No projection yet</span>
        : (
          <span className="draft-course">
            <span><Badge tone={OUTLOOK_TONES[student.outlook] || 'neutral'}>{student.outlook}</Badge></span>
            {student.plannedAt && <span className="text-muted text-small">Planned {formatDate(student.plannedAt)}</span>}
          </span>
        )),
    },
    ...(isCoordinator ? [{ key: 'advisor', header: 'Advisor', render: (student) => student.advisor?.fullName || '—' }] : []),
  ];

  return (
    <>
      <PageHeader
        title="Probation watch"
        subtitle={isCoordinator
          ? 'Students within 0.5 of the 3.7 probation line, closest first, with the GPA they project for this term.'
          : 'Your assigned students within 0.5 of the 3.7 probation line, closest first, with the GPA they project for this term.'}
        actions={<Button variant="secondary" onClick={reload} disabled={loading}>Refresh</Button>}
      />

      {loading && <PageLoader>Loading probation watchlist…</PageLoader>}
      {error && <Alert kind="error">{error}</Alert>}

      {!loading && !error && summary && (
        <>
          <StatGrid
            items={[
              { label: 'Students close to the line', value: summary.total },
              { label: 'At risk (below 3.7)', value: summary.atRisk },
              { label: 'On probation', value: summary.onProbation },
              { label: 'Expected to enter probation', value: summary.expectedToEnter },
              { label: 'Expected to recover', value: summary.expectedToRecover },
            ]}
          />
          <Card title={`Students to contact first (${students.length})`}>
            <Table columns={columns} rows={students} onRowClick={(student) => navigate(detailsPath(student))}
                   rowLabel={(student) => `Open details for ${student.fullName}`}
                   label="Students close to the probation line"
                   empty={isCoordinator ? 'No student is within 0.5 of the probation line.' : 'None of your assigned students is within 0.5 of the probation line.'} />
          </Card>
        </>
      )}
    </>
  );
}
