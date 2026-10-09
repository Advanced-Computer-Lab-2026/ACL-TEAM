import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader, Card, Alert, Badge, Table } from '../../../ui';
import api from '../../../api';

// Req 53 - Advisor: open an advising student's details from the search / filter results.
// Reached from the list at /advisor/students. The preferences button opens req 58's page.
const LIST_PATH = '/advisor/students';
const API_PATH = '/advisor-students';

const show = (value) => (value === undefined || value === null || value === '' ? '—' : value);
const formatDate = (value) => (value ? new Date(value).toLocaleString() : '—');

const DL = { display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '0.5rem 1.5rem', margin: 0 };
const DT = { fontWeight: 500 };
const DD = { margin: 0 };
const GRID = { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(22rem, 1fr))', gap: 'var(--space-3)', alignItems: 'start' };

const standingTone = (standing) => (standing === 'Probation' ? 'warning' : 'success');
const enrollmentTone = (status) => (status === 'active' ? 'success' : 'danger');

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
  const id = params.studentId || params.id; // works with either route parameter name
  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setStudent(null);
    api.get(`${API_PATH}/${id}`)
      .then(({ data }) => { if (!cancelled) setStudent(data); })
      .catch((err) => {
        if (!cancelled) setError(err.response?.data?.message || 'Could not load the student');
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [id]);

  const back = <Link className="btn btn-secondary" to={LIST_PATH}>Back to students</Link>;

  if (loading) {
    return (
      <>
        <PageHeader title="Student advising details" actions={back} />
        <Alert>Loading student…</Alert>
      </>
    );
  }

  if (error || !student) {
    return (
      <>
        <PageHeader title="Student advising details" actions={back} />
        <Alert kind="error">{error || 'Student not found'}</Alert>
      </>
    );
  }

  // Only show advising fields that have a value for this student.
  const statusRows = [
    ['Advising reason', student.advisingReason],
    ['Schedule status', student.scheduleStatus],
    ['Pending request', student.pendingRequestType],
    ['Workflow status', student.workflowStatus],
    ['Blocking step', student.blockingStep],
  ].filter(([, value]) => value !== undefined && value !== null && value !== '');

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
        actions={(
          <div className="toolbar" style={{ marginBottom: 0 }}>
            <Link className="btn btn-secondary" to={`${LIST_PATH}/${id}/schedule`}>View current schedule</Link>
            <Link className="btn btn-primary" to={`${LIST_PATH}/${id}/preferences`}>View scheduling preferences</Link>
            <Link className="btn btn-secondary" to={`${LIST_PATH}/${id}/history`}>Academic history</Link>
            <Link className="btn btn-secondary" to={`${LIST_PATH}/${id}/mandatory-courses`}>Mandatory courses</Link>
            {back}
          </div>
        )}
      />

      <div className="toolbar" style={{ alignItems: 'center' }}>
        {student.academicStanding && <Badge tone={standingTone(student.academicStanding)}>{student.academicStanding}</Badge>}
        {student.enrollmentStatus && <Badge tone={enrollmentTone(student.enrollmentStatus)}>Enrollment: {student.enrollmentStatus}</Badge>}
        {student.major && <Badge>{student.major}</Badge>}
        {student.currentSemester && <Badge>Semester {student.currentSemester}</Badge>}
      </div>

      <div style={GRID}>
        <Card title="Student">
          <dl style={DL}>
            <Row label="Full name">{show(student.fullName)}</Row>
            <Row label="Student ID">{show(student.studentId)}</Row>
            <Row label="GUC email">{show(student.email)}</Row>
            <Row label="Faculty">{show(student.faculty)}</Row>
            <Row label="Major">{show(student.major)}</Row>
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

      <Card title="Advisor history">
        <Table columns={historyColumns} rows={student.advisorHistory || []}
               empty="No advisor changes recorded." />
      </Card>
    </>
  );
}
