import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader, Card, Alert, Table, Badge } from '../../../ui';
import api from '../../../api';
import { useAuth } from '../../../context/AuthContext';
import { ROLE_PATHS } from '../../roleConfig';
import { TYPE_LABELS, describePreference } from '../preferenceFormat';

// Req 58 - Advisor, Coordinator: view an advising student's submitted scheduling preferences.
// Route: <role>/students/:studentId/preferences   Data: GET /api/preferences/student/:student
// Read only. Preferences may be satisfied when feasible, but every academic and scheduling rule still applies.

const columns = [
  { key: 'rank', header: 'Priority' },
  { key: 'type', header: 'Type', render: (r) => TYPE_LABELS[r.type] },
  { key: 'details', header: 'Preference', render: (r) => describePreference(r) },
];

export default function StudentPreferences() {
  const { studentId } = useParams();
  const { user } = useAuth();
  const base = ROLE_PATHS[user.role];

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    setLoading(true);
    setError('');
    setData(null);
    api.get(`/preferences/student/${encodeURIComponent(studentId)}`)
      .then(({ data: body }) => setData(body))
      .catch((err) => setError(err.response?.data?.message || 'Could not load the preferences'))
      .finally(() => setLoading(false));
  }, [studentId]);

  const prefs = data?.preferences;
  const rows = prefs ? prefs.items.map((item, i) => ({ ...item, rank: i + 1 })) : [];

  return (
    <>
      <PageHeader
        title="Scheduling preferences"
        subtitle={data ? `${data.student.fullName} (${data.student.studentId})` : undefined}
        actions={<Link className="btn btn-secondary" to={`${base}/students/${studentId}`}>Back to student</Link>}
      />

      {loading && <Alert>Loading preferences…</Alert>}
      {error && <Alert kind="error">{error}</Alert>}

      {data && (
        <>
          <Alert kind="info">
            Satisfy these preferences when feasible, but keep all academic and scheduling rules
            (mandatory courses, prerequisites, capacity, timetable clashes and credit-hour limits).
          </Alert>

          {!prefs ? (
            <Alert kind="warning">
              This student has not submitted any preferences. A schedule can still be created for them.
            </Alert>
          ) : (
            <Card title="Submitted preferences">
              <p>
                <Badge>Last updated {new Date(prefs.updatedAt).toLocaleString()}</Badge>
              </p>
              <Table columns={columns} rows={rows} empty="The student submitted an empty list of preferences." />
              {prefs.note && (
                <>
                  <h3 style={{ marginTop: 'var(--space-3)' }}>Note from the student</h3>
                  <p style={{ whiteSpace: 'pre-wrap' }}>{prefs.note}</p>
                </>
              )}
            </Card>
          )}
        </>
      )}
    </>
  );
}