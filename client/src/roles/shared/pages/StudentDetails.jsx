import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader, Card, Alert, Badge, Table } from '../../../ui';
import api from '../../../api';
import { useAuth } from '../../../context/AuthContext';
import { ROLE_PATHS } from '../../roleConfig';

// Req 9 (Coordinator, Administrator) and Req 53 (Advisor): details of the student picked from the list.
// Route: <role>/students/:studentId
// Advisors load from /advisor-students, everyone else from /students.

const show = (value) => (value === undefined || value === null || value === '' ? '—' : value);
const formatDate = (value) => (value ? new Date(value).toLocaleString() : '—');

const DL = { display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '0.5rem 1.5rem', margin: 0 };
const DT = { fontWeight: 500 };
const DD = { margin: 0 };
const GRID = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(22rem, 1fr))', gap: 'var(--space-3)', alignItems: 'start' };

const standingTone = (s) => (s === 'Probation' ? 'warning' : 'success');
const enrollmentTone = (s) => (s === 'active' ? 'success' : 'danger');

function Row({ label, children }) {
  return (
    <>
      <dt style={DT}>{label}</dt>
      <dd style={DD}>{children}</dd>
    </>
  );
}

export default function StudentDetails() {
  const params = useParams();
  const id = params.studentId || params.id;
  const { user } = useAuth();
  const base = ROLE_PATHS[user.role];
  const isAdvisor = user.role === 'Advisor';
  const isCoordinator = user.role === 'Coordinator';
  const isAdmin = user.role === 'Administrator';
  const apiPath = isAdvisor ? '/advisor-students' : '/students';

  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setStudent(null);
    api.get(`${apiPath}/${encodeURIComponent(id)}`)
      .then(({ data }) => { if (!cancelled) setStudent(data); })
      .catch((err) => {
        if (!cancelled) setError(err.response?.data?.message || 'Could not load the student');
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [id, apiPath]);

  const back = <Link className="btn btn-secondary" to={`${base}/students`}>Back to students</Link>;

  if (loading) {
    return (
      <>
        <PageHeader title="Student details" actions={back} />
        <Alert>Loading student…</Alert>
      </>
    );
  }

  if (error || !student) {
    return (
      <>
        <PageHeader title="Student details" actions={back} />
        <Alert kind="error">{error || 'Student not found'}</Alert>
      </>
    );
  }

  // Advisors only ever see advising students; for the others, check the type.
  const isAdvising = isAdvisor || student.studentType === 'Advising Student';
  const canSeeAcademicPages = (isAdvisor || isCoordinator) && isAdvising;

  const statusRows = [
    ['Advising reason', student.advisingReason],
    ['Schedule status', student.scheduleStatus],
    ['Pending request', student.pendingRequestType],
    ['Workflow status', student.workflowStatus],
    ['Blocking step', student.blockingStep],
  ].filter(([, v]) => v !== undefined && v !== null && v !== '');

  const historyColumns = [
    { key: 'changedAt', header: 'Date', render: (h) => formatDate(h.changedAt) },
    { key: 'from', header: 'From', render: (h) => show(h.from?.fullName) },
    { key: 'to', header: 'To', render: (h) => show(h.to?.fullName) },
    { key: 'changedBy', header: 'Changed by', render: (h) => show(h.changedBy?.fullName) },
  ];

  return (
    <>
      <PageHeader
        title={student.fullName}
        subtitle={`${show(student.studentId)} - ${show(student.email)}`}
        actions={back}
      />

      <div className="toolbar" style={{ alignItems: 'center' }}>
        {student.academicStanding && <Badge tone={standingTone(student.academicStanding)}>{student.academicStanding}</Badge>}
        {student.enrollmentStatus && <Badge tone={enrollmentTone(student.enrollmentStatus)}>Enrollment: {student.enrollmentStatus}</Badge>}
        {student.major && <Badge>{student.major}</Badge>}
        {student.currentSemester && <Badge>Semester {student.currentSemester}</Badge>}
      </div>

      <div className="toolbar">
        {isAdmin && (
          <Link className="btn btn-primary" to={`${base}/students/${id}/account`}>Manage account</Link>
        )}
        {canSeeAcademicPages && (
          <>
            <Link className="btn btn-secondary" to={`${base}/students/${id}/history`}>Academic history</Link>
            <Link className="btn btn-secondary" to={`${base}/students/${id}/transcript`}>Transcript</Link>
            <Link className="btn btn-secondary" to={`${base}/students/${id}/preferences`}>Scheduling preferences</Link>
            <Link className="btn btn-secondary" to={`${base}/students/${id}/mandatory-courses`}>Mandatory courses</Link>
          </>
        )}
      </div>

      <div style={GRID}>
        <Card title="Student">
          <dl style={DL}>
            <Row label="Full name">{show(student.fullName)}</Row>
            <Row label="Student ID">{show(student.studentId)}</Row>
            <Row label="GUC email">{show(student.email)}</Row>
            {student.studentType && <Row label="Student type">{student.studentType}</Row>}
            <Row label="Faculty">{show(student.faculty)}</Row>
            <Row label="Major">{show(student.major)}</Row>
            {student.accountStatus && (
              <Row label="Account">
                <Badge tone={student.accountStatus === 'active' ? 'success' : 'danger'}>{student.accountStatus}</Badge>
              </Row>
            )}
          </dl>
        </Card>

        <Card title="Academic record">
          <dl style={DL}>
            <Row label="GPA">{show(student.gpa)}</Row>
            <Row label="Academic standing">
              {student.academicStanding
                ? <Badge tone={standingTone(student.academicStanding)}>{student.academicStanding}</Badge>
                : '—'}
            </Row>
            <Row label="Study group">{show(student.studyGroup)}</Row>
            <Row label="Current semester">{show(student.currentSemester)}</Row>
            <Row label="Enrollment status">
              {student.enrollmentStatus
                ? <Badge tone={enrollmentTone(student.enrollmentStatus)}>{student.enrollmentStatus}</Badge>
                : '—'}
            </Row>
          </dl>
        </Card>
      </div>

      <div style={GRID}>
        <Card title="Advising status">
          {statusRows.length === 0 ? (
            <p style={{ marginTop: 0 }}>No advising request information recorded.</p>
          ) : (
            <dl style={DL}>
              {statusRows.map(([label, value]) => <Row key={label} label={label}>{value}</Row>)}
            </dl>
          )}
          <p style={{ color: 'var(--color-muted)', marginBottom: 0 }}>Last updated {formatDate(student.updatedAt)}</p>
        </Card>

        <Card title="Advisor">
          <dl style={DL}>
            <Row label="Current advisor">
              {student.advisor ? student.advisor.fullName : <Badge tone="warning">No advisor assigned</Badge>}
            </Row>
            {student.advisor && <Row label="Advisor email">{show(student.advisor.email)}</Row>}
          </dl>
        </Card>
      </div>

      {Array.isArray(student.advisorHistory) && (
        <Card title="Advisor history">
          <Table columns={historyColumns} rows={student.advisorHistory} empty="No advisor changes recorded." />
        </Card>
      )}
    </>
  );
}