import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader, Card, Table, Badge, Alert, PageLoader } from '../../../ui';
import api from '../../../api';
import { useAuth } from '../../../context/AuthContext';
import { ROLE_PATHS } from '../../roleConfig';

const columns = [
  { key: 'code', header: 'Course code' },
  { key: 'name', header: 'Course name' },
  {
    key: 'status',
    header: 'Recorded outcome',
    render: (course) => <Badge tone={course.status === 'failed' ? 'warning' : 'danger'}>{course.status}</Badge>,
  },
  { key: 'grade', header: 'Grade', render: (course) => course.grade || '—' },
  { key: 'creditHours', header: 'Credit hours' },
  { key: 'term', header: 'Term' },
];

export default function MandatoryCourses() {
  const { studentId } = useParams();
  const { user } = useAuth();
  const base = ROLE_PATHS[user.role];
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setResult(null);

    api.get(`/history/student/${encodeURIComponent(studentId)}/mandatory-courses`)
      .then(({ data }) => {
        if (active) setResult(data);
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.message || 'Could not load mandatory-course candidates.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [studentId]);

  return (
    <>
      <PageHeader
        title="Mandatory courses"
        subtitle={result ? `${result.student.fullName} (${result.student.studentId})` : undefined}
        actions={<Link className="btn btn-secondary" to={`${base}/students/${studentId}`}>Back to student</Link>}
      />

      {loading && <PageLoader>Loading mandatory-course candidates...</PageLoader>}
      {error && <Alert kind="error">{error}</Alert>}

      {result && (
        <>
          <Alert kind="info">
            Recorded failed and unattended courses are mandatory unless an approved removal applies.
            Approved removals and courses currently being retaken are excluded.
          </Alert>
          <Card title="Mandatory-course candidates">
            <Table
              columns={columns}
              rows={result.courses}
              empty="No unresolved failed or unattended course results are recorded."
            />
          </Card>
        </>
      )}
    </>
  );
}
