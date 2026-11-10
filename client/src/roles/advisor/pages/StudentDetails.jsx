import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader, Card, Alert, Badge, Field, Table } from '../../../ui';
import api from '../../../api';

// Advisor: open a student record from the database-wide student list.
// Reached from the list at /advisor/students. The preferences button opens req 58's page.
const LIST_PATH = '/advisor/students';
const API_PATH = '/advisor-students';

const show = (value) => (value === undefined || value === null || value === '' ? '—' : value);
const formatDate = (value) => (value ? new Date(value).toLocaleString() : '—');


const standingTone = (standing) => (standing === 'Probation' ? 'warning' : 'success');
const enrollmentTone = (status) => (status === 'active' ? 'success' : 'danger');

function Row({ label, children }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

export default function StudentDetails() {
  const params = useParams();
  const id = params.studentId || params.id; // works with either route parameter name
  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [draftPreferences, setDraftPreferences] = useState(undefined);
  const [projectSemester, setProjectSemester] = useState('Winter');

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

  const openDraftSchedule = async () => {
    setActionError('');
    try {
      const { data } = await api.post(`/students/${encodeURIComponent(id)}/open-draft-schedule`);
      setDraftPreferences(data.preferences);
      setStudent((current) => ({
        ...current,
        scheduleStatus: 'Open draft',
        workflowStatus: 'Draft',
        blockingStep: data.draft.blockingStep,
      }));
    } catch (err) {
      setActionError(err.response?.data?.message || 'Could not open the draft schedule');
    }
  };

  const addBachelorProject = async () => {
    setActionError('');
    try {
      const { data } = await api.post(`/students/${encodeURIComponent(id)}/bachelor-project`, { semester: projectSemester });
      setDraftPreferences(data.draft.preferencesSnapshot);
      setStudent((current) => ({
        ...current,
        scheduleStatus: 'Open draft',
        workflowStatus: 'Pending Approval',
        blockingStep: data.draft.blockingStep,
        bachelorProjectSemester: data.draft.bachelorProject?.semester || null,
      }));
    } catch (err) {
      setActionError(err.response?.data?.message || 'Could not add the bachelor project');
    }
  };

  const back = <Link className="btn btn-secondary" to={LIST_PATH}>Back to students</Link>;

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

  const isAdvisingStudent = student.studentType === 'Advising Student';
  const statusRows = [
    ...(isAdvisingStudent ? [
      ['Advising reason', student.advisingReason],
      ['Pending request', student.pendingRequestType],
      ['Standard credit-hour allowance', student.standardCreditHourAllowance],
      ...(Number(student.gpa) >= 3.7 || student.academicStanding === 'Probation'
        ? [['Maximum credit hours on probation', student.creditHourAllowance]]
        : []),
      ['Bachelor project eligible', student.bachelorProjectEligible === true ? 'Yes' : student.bachelorProjectEligible === false ? 'No' : undefined],
    ] : []),
    ['Schedule status', student.scheduleStatus],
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
          <div className="toolbar is-flush">
            <Link className="btn btn-secondary" to={`${LIST_PATH}/${id}/schedule`}>View current schedule</Link>
            <Link className="btn btn-primary" to={`${LIST_PATH}/${id}/preferences`}>View scheduling preferences</Link>
            <Link className="btn btn-secondary" to={`${LIST_PATH}/${id}/history`}>Academic history</Link>
            <Link className="btn btn-secondary" to={`${LIST_PATH}/${id}/transcript`}>Transcript</Link>
            <Link className="btn btn-secondary" to={`${LIST_PATH}/${id}/mandatory-courses`}>Mandatory courses</Link>
            {isAdvisingStudent && (
              <>
                <button type="button" className="btn btn-secondary" onClick={openDraftSchedule}>Open draft schedule</button>
                <Field as="select" label="Bachelor project term" name="projectSemester" value={projectSemester}
                       onChange={(event) => setProjectSemester(event.target.value)}>
                  <option value="Winter">Winter</option>
                  <option value="Spring">Spring</option>
                </Field>
                <button type="button" className="btn btn-primary" onClick={addBachelorProject}
                        disabled={!student.bachelorProjectEligible}>Add bachelor project</button>
                <Link className="btn btn-primary" to={`${LIST_PATH}/${id}/mandatory-course-removal`}>Request course removal</Link>
              </>
            )}
            {back}
          </div>
        )}
      />

      {actionError && <Alert kind="error">{actionError}</Alert>}
      {draftPreferences !== undefined && (
        <Card title="Preferences shown on the draft">
          {!draftPreferences ? (
            <p className="text-muted mb-0">No preferences were submitted. The draft schedule was still created.</p>
          ) : (
            <>
              {draftPreferences.items?.length ? (
                <ol>
                  {draftPreferences.items.map((item, index) => (
                    <li key={`${item.type}-${index}`}>
                      {[item.type, item.day, item.start && `${item.start}-${item.end}`, item.courseCode, item.groupNumber && `Group ${item.groupNumber}`]
                        .filter(Boolean).join(' · ')}
                    </li>
                  ))}
                </ol>
              ) : <p className="text-muted">The student submitted no preference items.</p>}
              {draftPreferences.note && <p className="mb-0">Note: {draftPreferences.note}</p>}
            </>
          )}
        </Card>
      )}

      <div className="toolbar align-center">
        {student.academicStanding && <Badge tone={standingTone(student.academicStanding)}>{student.academicStanding}</Badge>}
        {student.enrollmentStatus && <Badge tone={enrollmentTone(student.enrollmentStatus)}>Enrollment: {student.enrollmentStatus}</Badge>}
        {student.major && <Badge>{student.major}</Badge>}
        {student.currentSemester && <Badge>Semester {student.currentSemester}</Badge>}
      </div>

      <div className="card-grid">
        <Card title="Student">
          <dl className="details-list">
            <Row label="Full name">{show(student.fullName)}</Row>
            <Row label="Student ID">{show(student.studentId)}</Row>
            <Row label="Student type">{show(student.studentType)}</Row>
            <Row label="GUC email">{show(student.email)}</Row>
            <Row label="Faculty">{show(student.faculty)}</Row>
            <Row label="Major">{show(student.major)}</Row>
          </dl>
        </Card>

        <Card title="Academic record">
          <dl className="details-list">
            <Row label="GPA">{show(student.gpa?.toFixed(1))}</Row>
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

      <div className="card-grid">
        <Card title="Advising status">
          {statusRows.length === 0 ? (
            <p className="mt-0">No advising request information recorded.</p>
          ) : (
            <dl className="details-list">
              {statusRows.map(([label, value]) => <Row key={label} label={label}>{value}</Row>)}
            </dl>
          )}
          <p className="text-muted mb-0">Last updated {formatDate(student.updatedAt)}</p>
        </Card>

        <Card title="Advisor">
          <dl className="details-list">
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
