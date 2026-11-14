import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader, Card, Alert, Badge, Button, Field, Table, ReopenScheduleDialog } from '../../../ui';
import api from '../../../api';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../feedback/ToastContext';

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
  const { user } = useAuth();
  const toast = useToast();
  const [student, setStudent] = useState(null);
  const [hasGraduationPlan, setHasGraduationPlan] = useState(false);
  const [graduationPlanError, setGraduationPlanError] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [draftPreferences, setDraftPreferences] = useState(undefined);
  const [projectSemester, setProjectSemester] = useState('Winter');
  const [slotRequests, setSlotRequests] = useState([]);
  const [probationInfo, setProbationInfo] = useState(null);
  const [reopeningReason, setReopeningReason] = useState('');
  const [reopenDialogOpen, setReopenDialogOpen] = useState(false);
  const [decisionBusy, setDecisionBusy] = useState(false);
  const isMyStudent = Boolean(student)
    && String(student.advisor?._id || student.advisor || '') === String(user?.id || user?._id || '');

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    setStudent(null);
    api.get(`${API_PATH}/${id}`)
      .then(({ data }) => {
        if (cancelled) return;
        setStudent(data);
        if (data.studentType === 'Advising Student') {
          api.get('/schedules/slot-change-requests', { params: { studentId: data._id || id } })
            .then(({ data: resData }) => { if (!cancelled) setSlotRequests(resData.requests || []); })
            .catch(() => {});
          api.get(`/students/${encodeURIComponent(data._id || id)}/probation-status`)
            .then(({ data: probData }) => { if (!cancelled) setProbationInfo(probData); })
            .catch(() => {});
        }
      })
      .catch((err) => {
        if (!cancelled) setError(err.response?.data?.message || 'Could not load the student');
      })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [id]);

  useEffect(() => {
    let cancelled = false;
    setHasGraduationPlan(false);
    setGraduationPlanError('');
    if (!isMyStudent) return () => { cancelled = true; };

    api.get(`/graduation-plans/${encodeURIComponent(id)}/view`)
      .then(() => { if (!cancelled) setHasGraduationPlan(true); })
      .catch((requestError) => {
        if (cancelled || requestError.response?.status === 404) return;
        setGraduationPlanError(requestError.response?.data?.message || 'Could not check for a graduation plan.');
      });
    return () => { cancelled = true; };
  }, [id, isMyStudent]);

  const decideSlotRequest = async (requestId, decision) => {
    setActionError('');
    setActionSuccess('');
    try {
      const { data } = await api.patch(`/schedules/slot-change-requests/${requestId}/decision`, { decision });
      setSlotRequests((prev) => prev.map((r) => (r._id === requestId ? data.request : r)));
      setActionSuccess(data.message);
    } catch (err) {
      setActionError(err.response?.data?.message || 'Could not decide slot-change request');
    }
  };

  const sendProbationWarning = async () => {
    setActionError('');
    setActionSuccess('');
    try {
      const { data } = await api.post(`/students/${encodeURIComponent(id)}/probation-warning`);
      setProbationInfo(data);
      setActionSuccess(data.message);
    } catch (err) {
      setActionError(err.response?.data?.message || 'Could not send probation termination warning email');
    }
  };

  const triggerStudentDecision = async (endpoint, payload) => {
    if (decisionBusy) return false;
    setDecisionBusy(true);
    setActionError('');
    setActionSuccess('');
    try {
      const { data } = await api.post(`/students/${encodeURIComponent(id)}/${endpoint}`, payload);
      if (endpoint === 'schedule-lifecycle') toast.success(data.message);
      else setActionSuccess(data.message);
      if (data.workflowStatus || data.scheduleStatus) {
        setStudent((current) => ({
          ...current,
          ...(data.workflowStatus ? { workflowStatus: data.workflowStatus } : {}),
          ...(data.scheduleStatus ? { scheduleStatus: data.scheduleStatus } : {}),
          ...(data.blockingStep !== undefined ? { blockingStep: data.blockingStep } : {}),
        }));
      }
      return true;
    } catch (err) {
      setActionError(err.response?.data?.message || 'Could not record advising decision');
      if (endpoint === 'schedule-lifecycle') toast.error(err.response?.data?.message || 'Could not update schedule');
      return false;
    } finally {
      setDecisionBusy(false);
    }
  };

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
  // Advisors can view every advising student (req 50), but drafts, the bachelor project and
  // removal requests are only for their own students; the server refuses the others.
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
            {hasGraduationPlan && (
              <Link className="btn btn-primary" to={`${LIST_PATH}/${id}/graduation-plan`}>View graduation plan</Link>
            )}
            {isAdvisingStudent && isMyStudent && (
              <>
                {student.scheduleStatus !== 'Processed' && <Button variant="secondary" onClick={openDraftSchedule}>Open draft schedule</Button>}
                <Link className="btn btn-primary" to={`${LIST_PATH}/${id}/draft-schedule`}>{student.scheduleStatus === 'Processed' ? 'View finalized schedule / reopen' : 'Build draft schedule'}</Link>
                <Field as="select" label="Bachelor project term" name="projectSemester" value={projectSemester}
                       onChange={(event) => setProjectSemester(event.target.value)}>
                  <option value="Winter">Winter</option>
                  <option value="Spring">Spring</option>
                </Field>
                <Button onClick={addBachelorProject}
                        disabled={!student.bachelorProjectEligible}>Add bachelor project</Button>
                <Link className="btn btn-primary" to={`${LIST_PATH}/${id}/mandatory-course-removal`}>Request course removal</Link>
                <Link className="btn btn-secondary" to={`${LIST_PATH}/${id}/extra-hours-request`}>Request extra hours</Link>
              </>
            )}
            {back}
          </div>
        )}
      />

      {isAdvisingStudent && !isMyStudent && (
        <Alert>
          {student.advisor
            ? `${student.advisor.fullName} is this student's advisor. Only they can open the draft schedule, add the bachelor project or request a mandatory-course removal.`
            : 'This student has no advisor yet. Drafts and removal requests are made by the assigned advisor.'}
        </Alert>
      )}
      {actionError && <Alert kind="error">{actionError}</Alert>}
      {actionSuccess && <Alert kind="success">{actionSuccess}</Alert>}
      {graduationPlanError && <Alert kind="error">{graduationPlanError}</Alert>}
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

      {isAdvisingStudent && probationInfo && (
        <Card title="Probation termination warning status">
          <dl className="details-list">
            <Row label="Consecutive semesters on probation">{probationInfo.consecutiveProbationSemesters}</Row>
            <Row label="Evaluation cycle">{show(probationInfo.evaluationCycle)}</Row>
            <Row label="Termination warning required">
              <Badge tone={probationInfo.qualifiesForTerminationWarning ? 'warning' : 'success'}>
                {probationInfo.qualifiesForTerminationWarning ? 'Yes (2+ consecutive semesters)' : 'No'}
              </Badge>
            </Row>
            <Row label="Warning email status">
              <Badge tone={probationInfo.alreadyWarnedForCycle ? 'info' : 'neutral'}>
                {probationInfo.alreadyWarnedForCycle ? 'Sent for current cycle' : 'Not sent yet'}
              </Badge>
            </Row>
          </dl>
          {probationInfo.qualifiesForTerminationWarning && (
            <div className="toolbar is-flush mt-2">
              <Button variant="primary" onClick={sendProbationWarning} disabled={probationInfo.alreadyWarnedForCycle}>
                {probationInfo.alreadyWarnedForCycle ? 'Warning email already sent' : 'Send probation termination warning email'}
              </Button>
            </div>
          )}
        </Card>
      )}

      {isAdvisingStudent && (
        <Card title="Slot-change requests">
          <Table
            columns={[
              { key: 'courseCode', header: 'Course' },
              { key: 'slotType', header: 'Type' },
              { key: 'toGroupNumber', header: 'Target group', render: (r) => `Group ${r.toGroupNumber}` },
              { key: 'reason', header: 'Reason', render: (r) => show(r.reason) },
              { key: 'status', header: 'Status', render: (r) => <Badge>{r.status}</Badge> },
              {
                key: 'actions',
                header: 'Decision',
                render: (r) =>
                  r.status === 'Pending' ? (
                    <div className="toolbar is-flush">
                      <Button variant="primary" onClick={() => decideSlotRequest(r._id, 'Approved')}>Approve</Button>
                      <Button variant="danger" onClick={() => decideSlotRequest(r._id, 'Rejected')}>Reject</Button>
                    </div>
                  ) : '—',
              },
            ]}
            rows={slotRequests}
            empty="No slot-change requests from this student."
          />
        </Card>
      )}

      {isAdvisingStudent && (
        <Card title="Advising workflow & request decisions" subtitle="Trigger schedule review, lifecycle, extra-hours, or graduation/exit-exam notifications for this advising student">
          <div className="toolbar is-flush">
            <Link className="btn btn-primary" to={`/advisor/students/${student._id || id}/draft-schedule`}>
              Validate and send for review
            </Link>
            <Link className="btn btn-secondary" to={`/advisor/students/${student._id || id}/draft-schedule`}>
              Review and process schedule
            </Link>
            <Button variant="secondary" disabled={decisionBusy || student.scheduleStatus !== 'Processed'} onClick={() => {
              setReopeningReason('');
              setActionError('');
              setReopenDialogOpen(true);
            }}>Reopen schedule</Button>
            <Button variant="secondary" onClick={() => triggerStudentDecision('extra-hours-decision', { decision: 'Approved', requestedHours: 2 })}>
              Approve extra hours (+2h)
            </Button>
            <Button variant="secondary" onClick={() => triggerStudentDecision('graduation-decision', { decisionType: 'graduation_plan', decision: 'Approved' })}>
              Approve graduation plan
            </Button>
          </div>
          <ReopenScheduleDialog open={reopenDialogOpen} reason={reopeningReason} onReasonChange={setReopeningReason}
            busy={decisionBusy} error={actionError} onCancel={() => {
              setReopenDialogOpen(false);
              setReopeningReason('');
              setActionError('');
            }} onConfirm={async () => {
              if (await triggerStudentDecision('schedule-lifecycle', { action: 'reopened', reason: reopeningReason.trim() })) {
                setReopenDialogOpen(false);
                setReopeningReason('');
              }
            }} />
        </Card>
      )}
    </>
  );
}
