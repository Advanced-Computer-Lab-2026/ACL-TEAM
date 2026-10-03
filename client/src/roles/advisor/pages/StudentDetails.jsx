import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { PageHeader, Card, Button, Alert, Badge, Table } from '../../../ui';
import api from '../../../api';

// Advisor - open an advising student's details from the search / filter results.
// Assumes the list page is at /advisor/students and the API path below. Adjust both if yours differ.
const LIST_PATH = '/advisor/students';
const API_PATH = '/advisor-students';

const show = (value) => (value === undefined || value === null || value === '' ? '—' : value);
const formatDate = (value) => (value ? new Date(value).toLocaleString() : '—');

function Detail({ label, children }) {
  return (
    <p>
      <strong>{label}:</strong> {children}
    </p>
  );
}

export default function StudentDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    api.get(`${API_PATH}/${id}`)
      .then(({ data }) => { if (!cancelled) setStudent(data); })
      .catch((err) => {
        if (!cancelled) setError(err.response?.data?.message || 'Could not load the student');
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [id]);

  const back = (
    <Button variant="secondary" onClick={() => navigate(LIST_PATH)}>Back to students</Button>
  );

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
        subtitle={`Student ID ${show(student.studentId)}`}
        actions={back}
      />

      <Card title="Student">
        <Detail label="Full name">{show(student.fullName)}</Detail>
        <Detail label="Student ID">{show(student.studentId)}</Detail>
        <Detail label="Email">{show(student.email)}</Detail>
        <Detail label="Faculty">{show(student.faculty)}</Detail>
        <Detail label="Major">{show(student.major)}</Detail>
      </Card>

      <Card title="Academic record">
        <Detail label="GPA">{show(student.gpa)}</Detail>
        <Detail label="Academic standing">
          {student.academicStanding ? <Badge>{student.academicStanding}</Badge> : '—'}
        </Detail>
        <Detail label="Study group">{show(student.studyGroup)}</Detail>
        <Detail label="Current semester">{show(student.currentSemester)}</Detail>
        <Detail label="Enrollment status">{show(student.enrollmentStatus)}</Detail>
      </Card>

      <Card title="Advising status">
        {statusRows.length === 0 ? (
          <p>No advising request information recorded.</p>
        ) : (
          statusRows.map(([label, value]) => (
            <Detail key={label} label={label}>{value}</Detail>
          ))
        )}
        <Detail label="Last updated">{formatDate(student.updatedAt)}</Detail>
      </Card>

      <Card title="Advisor">
        <Detail label="Current advisor">
          {student.advisor ? `${student.advisor.fullName} (${student.advisor.email})` : 'No advisor assigned'}
        </Detail>
      </Card>

      <Card title="Advisor history">
        <Table columns={historyColumns} rows={student.advisorHistory || []}
               empty="No advisor changes recorded." />
      </Card>
    </>
  );
}