import { useState } from 'react';
import api, { getErrorMessage } from '../../../api';
import { useToast } from '../../../feedback/ToastContext';
import { Card, Field, Button, Alert, Table, Badge, formatDateTime } from '../../../ui';

// Req 14 - Coordinator assigns or reassigns an advisor to an advising student.
// Opened from a row of the "Advisors in the advising system" table on the Advisors page.
// Props: advisor ({ fullName, email }), onClose (function)

const when = (d) => (d ? formatDateTime(d) : '');
const messageOf = (err, fallback) => (err.response && err.response.data && err.response.data.message) || fallback;

const historyColumns = [
  { key: 'changedAt', header: 'When', render: (h) => when(h.changedAt) },
  { key: 'from', header: 'Previous advisor', render: (h) => h.from || 'None' },
  { key: 'to', header: 'New advisor' },
  { key: 'changedBy', header: 'Changed by' },
];

export default function AssignAdvisorPanel({ advisor, onClose }) {
  const [key, setKey] = useState('');
  const [student, setStudent] = useState(null);
  const [notice, setNotice] = useState(null); // { kind: 'error', text } - lookup errors only
  // Set right after a successful assign/reassign: { from: previous advisor name or null, to: new advisor name }
  const [assigned, setAssigned] = useState(null);
  const toast = useToast();
  const [busy, setBusy] = useState(false);

  const lookUp = async (e) => {
    e.preventDefault();
    setNotice(null);
    setStudent(null);
    setAssigned(null);
    setBusy(true);
    try {
      const { data } = await api.get(`/advisor-assignments/${encodeURIComponent(key.trim())}`);
      setStudent(data);
    } catch (err) {
      setNotice({ kind: 'error', text: messageOf(err, 'Could not look up that student') });
    } finally {
      setBusy(false);
    }
  };

  const assign = async () => {
    setNotice(null);
    setBusy(true);
    try {
      const { data } = await api.patch(`/advisor-assignments/${encodeURIComponent(student.id)}`, {
        advisorEmail: advisor.email,
      });
      setAssigned({ from: student.advisor ? student.advisor.fullName : null, to: advisor.fullName });
      setStudent(data.student);
      toast.success(data.message);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not assign the advisor'));
    } finally {
      setBusy(false);
    }
  };

  // Only true when the advisor was already assigned at lookup time, not after we just assigned them.
  const alreadyAdvisor = !assigned && Boolean(student && student.advisor && student.advisor.email === advisor.email);

  return (
    <Card title={`Assign a student to ${advisor.fullName}`}>
      <form onSubmit={lookUp} className="toolbar">
        <Field label="Student ID or GUC email" name="studentKey" placeholder="64-20001"
               value={key} onChange={(e) => setKey(e.target.value)} />
        <Button type="submit" disabled={busy || !key.trim()}>Look up student</Button>
        <Button variant="secondary" onClick={onClose}>Close</Button>
      </form>

      {notice && <Alert kind={notice.kind}>{notice.text}</Alert>}

      {student && (
        <>
          <p><strong>{student.fullName}</strong> ({student.studentId}) - {student.email}</p>
          <p>
            Current advisor:{' '}
            {student.advisor
              ? `${student.advisor.fullName} (${student.advisor.email})`
              : <Badge tone="warning">No advisor yet</Badge>}
          </p>

          {assigned ? (
            <Alert kind="success">
              {assigned.from
                ? `Reassigned from ${assigned.from} to ${assigned.to}.`
                : `${assigned.to} is now the advisor of ${student.fullName}.`}
            </Alert>
          ) : alreadyAdvisor ? (
            <Alert kind="info">{advisor.fullName} is already this student's advisor.</Alert>
          ) : (
            <Button onClick={assign} disabled={busy}>
              {student.advisor ? `Reassign to ${advisor.fullName}` : `Assign ${advisor.fullName}`}
            </Button>
          )}

          <h3>Advisor history</h3>
          <Table columns={historyColumns} rows={student.history} empty="No advisor changes yet." />
        </>
      )}
    </Card>
  );
}