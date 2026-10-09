import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader, Card, Alert, Badge, Button, Field } from '../../../ui';
import api from '../../../api';
import { useAuth } from '../../../context/AuthContext';
import { ROLE_PATHS } from '../../roleConfig';

// Req 9 - Coordinator, Administrator: details of the student picked from the list.
// Route: <role>/students/:studentId  (the list sends the student's database id)

const DL = { display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '0.5rem 1.5rem', margin: 0 };
const DT = { fontWeight: 500 };
const DD = { margin: 0 };

const show = (value) => (value === undefined || value === null || value === '' ? '—' : value);

function Row({ label, children }) {
  return (
    <>
      <dt style={DT}>{label}</dt>
      <dd style={DD}>{children}</dd>
    </>
  );
}

export default function StudentDetails() {
  const { studentId } = useParams();
  const { user } = useAuth();
  const base = ROLE_PATHS[user.role];

  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [groups, setGroups] = useState([]);
  const [groupId, setGroupId] = useState('');
  const [assignmentError, setAssignmentError] = useState('');
  const [assignmentMessage, setAssignmentMessage] = useState('');
  const [assigning, setAssigning] = useState(false);

  useEffect(() => {
    setLoading(true);
    setError('');
    setStudent(null);
    api.get(`/students/${encodeURIComponent(studentId)}`)
      .then(({ data }) => setStudent(data))
      .catch((err) => setError(err.response?.data?.message || 'Could not load the student'))
      .finally(() => setLoading(false));
  }, [studentId]);

  const isAdvising = student?.studentType === 'Advising Student';
  const isNormal = student?.studentType === 'Normal Student';

  useEffect(() => {
    if (user.role !== 'Coordinator' || !isNormal) return undefined;
    let cancelled = false;
    api.get('/standard-schedule-groups', { params: { major: student.major, semester: student.currentSemester } })
      .then(({ data }) => {
        if (cancelled) return;
        setGroups(data.groups || []);
        setGroupId(student.standardScheduleGroup || '');
      })
      .catch((err) => { if (!cancelled) setAssignmentError(err.response?.data?.message || 'Could not load standard schedule groups'); });
    return () => { cancelled = true; };
  }, [isNormal, student?.currentSemester, student?.major, student?.standardScheduleGroup, user.role]);

  const assignGroup = async (event) => {
    event.preventDefault();
    if (!groupId) return;
    setAssigning(true);
    setAssignmentError('');
    setAssignmentMessage('');
    try {
      const { data } = await api.put(`/standard-schedule-groups/${groupId}/students/${student.id}`);
      setAssignmentMessage(data.message);
      setStudent((current) => ({ ...current, studyGroup: data.student.studyGroup, standardScheduleGroup: data.student.standardScheduleGroup, scheduleStatus: data.student.scheduleStatus }));
    } catch (err) {
      setAssignmentError(err.response?.data?.message || 'Could not assign the standard schedule group');
    } finally {
      setAssigning(false);
    }
  };

  return (
    <>
      <PageHeader
        title={student ? student.fullName : 'Student details'}
        subtitle={student ? `${student.studentId} - ${student.email}` : undefined}
        actions={<Link className="btn btn-secondary" to={`${base}/students`}>Back to students</Link>}
      />

      {loading && <Alert>Loading student…</Alert>}
      {error && <Alert kind="error">{error}</Alert>}

      {student && (
        <>
          <Card title="Student">
            <dl style={DL}>
              <Row label="Full name">{student.fullName}</Row>
              <Row label="GUC email">{student.email}</Row>
              <Row label="Student ID">{show(student.studentId)}</Row>
              <Row label="Student type">{student.studentType}</Row>
              <Row label="Faculty">{show(student.faculty)}</Row>
              <Row label="Major">{show(student.major)}</Row>
              <Row label="Current semester">{show(student.currentSemester)}</Row>
              <Row label="Study group">{show(student.studyGroup)}</Row>
              <Row label="GPA (0.7 best, 5.0 worst)">{show(student.gpa)}</Row>
              <Row label="Academic standing">
                {student.academicStanding
                  ? <Badge tone={student.academicStanding === 'Probation' ? 'warning' : 'success'}>{student.academicStanding}</Badge>
                  : '—'}
              </Row>
              <Row label="Enrollment">{show(student.enrollmentStatus)}</Row>
              <Row label="Account">
                <Badge tone={student.accountStatus === 'active' ? 'success' : 'danger'}>{student.accountStatus}</Badge>
              </Row>
            </dl>
          </Card>

          <Card title="Scheduling">
            <dl style={DL}>
              <Row label="Workflow status">{show(student.workflowStatus)}</Row>
              <Row label="Blocking step">{show(student.blockingStep)}</Row>
              <Row label="Assigned advisor">
                {student.advisor ? `${student.advisor.fullName} (${student.advisor.email})` : 'No advisor assigned'}
              </Row>
              <Row label="Last updated">{student.updatedAt ? new Date(student.updatedAt).toLocaleString() : '—'}</Row>
            </dl>
          </Card>

          {user.role === 'Coordinator' && isNormal && (
            <Card title="Standard schedule group">
              {assignmentError && <Alert kind="error">{assignmentError}</Alert>}
              {assignmentMessage && <Alert kind="success">{assignmentMessage}</Alert>}
              <form className="toolbar" onSubmit={assignGroup}>
                <Field as="select" name="standardScheduleGroup" label="Published schedule group" value={groupId}
                       onChange={(event) => setGroupId(event.target.value)} disabled={!groups.length || assigning}>
                  <option value="">Choose a group</option>
                  {groups.map((group) => (
                    <option key={group._id} value={group._id}>
                      {group.name} ({group.term?.name} {group.term?.academicYear})
                    </option>
                  ))}
                </Field>
                <Button type="submit" disabled={!groupId || assigning}>
                  {assigning ? 'Assigning…' : student.standardScheduleGroup === groupId ? 'Reassign group' : 'Assign group'}
                </Button>
              </form>
              {!groups.length && <p>No published group matches this student&apos;s major and semester.</p>}
            </Card>
          )}

          <div className="toolbar">
            <Link className="btn btn-secondary" to={`${base}/students/${student.id}/schedule`}>View current schedule</Link>
            {user.role === 'Administrator' && (
              <Link className="btn btn-primary" to={`${base}/students/${student.id}/account`}>Manage account</Link>
            )}
            {user.role === 'Coordinator' && (
              <>
                <Link className="btn btn-secondary" to={`${base}/students/${student.id}/history`}>Academic history</Link>
                <Link className="btn btn-secondary" to={`${base}/students/${student.id}/transcript`}>Transcript</Link>
              </>
            )}
            {user.role === 'Coordinator' && isAdvising && (
              <>
                <Link className="btn btn-secondary" to={`${base}/students/${student.id}/preferences`}>Scheduling preferences</Link>
                <Link className="btn btn-secondary" to={`${base}/students/${student.id}/mandatory-courses`}>Mandatory courses</Link>
              </>
            )}
          </div>
        </>
      )}
    </>
  );
}
