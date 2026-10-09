import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader, Card, Table, Badge, Alert } from '../../../ui';
import api from '../../../api';
import { useAuth } from '../../../context/AuthContext';
import { ROLE_PATHS } from '../../roleConfig';

const show = (value) => value === null || value === undefined || value === '' ? '—' : value;
const termSeason = (seasons) => seasons?.length ? seasons.join(', ') : 'Not specified';
const summaryGridStyle = {
  display: 'grid',
  gridTemplateColumns: 'max-content 1fr',
  gap: '0.5rem 1.5rem',
  margin: 0,
};

const completedColumns = [
  { key: 'code', header: 'Course' },
  { key: 'name', header: 'Course name' },
  { key: 'term', header: 'Term' },
  { key: 'grade', header: 'Grade', render: (course) => show(course.grade) },
  { key: 'numericGrade', header: 'Numeric grade', render: (course) => show(course.numericGrade?.toFixed(1)) },
  { key: 'creditHours', header: 'Credit hours' },
];

const currentColumns = [
  { key: 'code', header: 'Course' },
  { key: 'name', header: 'Course name' },
  { key: 'term', header: 'Term' },
  { key: 'creditHours', header: 'Credit hours' },
  { key: 'result', header: 'Status', render: () => <Badge>Registered</Badge> },
];

const remainingColumns = [
  { key: 'code', header: 'Course' },
  { key: 'name', header: 'Course name' },
  { key: 'creditHours', header: 'Credit hours' },
  {
    key: 'prerequisites',
    header: 'Prerequisites',
    render: (course) => course.prerequisites?.length ? course.prerequisites.join(', ') : 'None',
  },
  {
    key: 'offeringSeason',
    header: 'Offering season',
    render: (course) => termSeason(course.offeringSeason),
  },
];

export default function AcademicHistory() {
  const { studentId } = useParams();
  const { user } = useAuth();
  const base = ROLE_PATHS[user.role];
  const isStudent = ['Normal Student', 'Advising Student'].includes(user.role);
  const [history, setHistory] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setHistory(null);

    const request = isStudent
      ? api.get('/history/me')
      : api.get(`/history/student/${encodeURIComponent(studentId)}`);

    request
      .then(({ data }) => {
        if (active) setHistory(data);
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.message || 'Could not load academic history.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [isStudent, studentId]);

  const backLink = isStudent ? base : `${base}/students/${studentId}`;
  const student = history?.student;

  return (
    <>
      <PageHeader
        title="Academic history"
        subtitle={student ? `${student.fullName} (${student.studentId})` : undefined}
        actions={<Link className="btn btn-secondary" to={backLink}>Back</Link>}
      />

      {loading && <Alert>Loading academic history...</Alert>}
      {error && <Alert kind="error">{error}</Alert>}

      {history && (
        <>
          <Card title="Academic summary">
            <dl style={summaryGridStyle}>
              <dt>Advisor</dt>
              <dd>{student.advisor?.fullName || 'No advisor assigned'}</dd>
              <dt>Major</dt>
              <dd>{show(student.major)}</dd>
              <dt>GPA (German scale)</dt>
              <dd>{show(student.gpa)}</dd>
              <dt>Completed credit hours</dt>
              <dd>{student.completedHours}</dd>
              <dt>Current semester</dt>
              <dd>{show(student.currentSemester)}</dd>
            </dl>
          </Card>

          <Card title="Completed courses with grades">
            <Table
              columns={completedColumns}
              rows={history.completedCourses}
              empty="No completed course results are recorded."
            />
          </Card>

          <Card title="Current courses">
            <Table
              columns={currentColumns}
              rows={history.currentCourses}
              empty="No courses are registered in the current term."
            />
          </Card>

          <Card title="Remaining courses">
            <Table
              columns={remainingColumns}
              rows={history.remainingCourses}
              empty="No remaining required courses were found in the curriculum for this major."
            />
          </Card>

          {!!history.electiveOptions?.length && (
            <Card title="Elective options">
              <p>These are catalogue options, not a claim that every listed elective is required.</p>
              <Table columns={remainingColumns} rows={history.electiveOptions} />
            </Card>
          )}
        </>
      )}
    </>
  );
}
