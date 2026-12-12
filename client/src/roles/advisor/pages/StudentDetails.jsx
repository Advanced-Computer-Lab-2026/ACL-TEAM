import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader, Card, Alert, Badge, Button, Field, Table, StudentTypeBadge, WorkflowBadge, SheetSection, Fact, formatDateTime, PageLoader } from '../../../ui';
import api from '../../../api';
import { useAuth } from '../../../context/AuthContext';
import { useToast } from '../../../feedback/ToastContext';
import DraftSchedulePreview from '../../shared/components/DraftSchedulePreview';
import { TYPE_LABELS, describePreference } from '../../shared/preferenceFormat';

// Advisor: open a student record from the database-wide student list.
// Reached from the list at /advisor/students.
const LIST_PATH = '/advisor/students';
const API_PATH = '/advisor-students';

const show = (value) => (value === undefined || value === null || value === '' ? '—' : value);
const formatDate = formatDateTime;


const standingTone = (standing) => (standing === 'Probation' ? 'warning' : 'success');
const sentenceCase = (value) => (value ? value.charAt(0).toUpperCase() + value.slice(1) : value);

export default function StudentDetails() {
  const params = useParams();
  const id = params.studentId || params.id; // works with either route parameter name
  const { user } = useAuth();
  const toast = useToast();
  const [student, setStudent] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [draftPreferences, setDraftPreferences] = useState(undefined);
  const [draftPreview, setDraftPreview] = useState(null); // the opened draft, shown read-only
  const [busyAction, setBusyAction] = useState('');
  const [projectSemester, setProjectSemester] = useState('Winter');
  const [probationInfo, setProbationInfo] = useState(null);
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

  const loadDraftPreview = async () => {
    const { data } = await api.get(`/students/${encodeURIComponent(id)}/draft-schedule`);
    setDraftPreview(data.draft);
  };

  const openDraftSchedule = async () => {
    setActionError('');
    setBusyAction('open');
    try {
      const { data } = await api.post(`/students/${encodeURIComponent(id)}/open-draft-schedule`);
      await loadDraftPreview().catch(() => {});
      toast.success(data.message);
      setDraftPreferences(data.preferences);
      setStudent((current) => ({
        ...current,
        scheduleStatus: 'Open draft',
        workflowStatus: 'Draft',
        blockingStep: data.draft.blockingStep,
      }));
    } catch (err) {
      setActionError(err.response?.data?.message || 'Could not open the draft schedule');
      toast.error(err.response?.data?.message || 'Could not open the draft schedule');
    } finally {
      setBusyAction('');
    }
  };

  const addBachelorProject = async () => {
    setActionError('');
    setBusyAction('project');
    try {
      const { data } = await api.post(`/students/${encodeURIComponent(id)}/bachelor-project`, { semester: projectSemester });
      toast.success(data.message);
      await loadDraftPreview().catch(() => {});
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
      toast.error(err.response?.data?.message || 'Could not add the bachelor project');
    } finally {
      setBusyAction('');
    }
  };

  const back = <Link className="btn btn-secondary" to={LIST_PATH}>Back to students</Link>;

  if (loading) {
    return (
      <>
        <PageHeader title="Student details" actions={back} />
        <PageLoader>Loading student…</PageLoader>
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
        subtitle={`${show(student.studentId)} · ${show(student.email)}`}
        meta={<StudentTypeBadge type={student.studentType} />}
        actions={(
          <div className="toolbar is-flush">
            {/* One primary action, chosen by where the schedule is in its workflow. */}
            {isAdvisingStudent && isMyStudent && (student.workflowStatus === 'Not Started'
              ? <Button onClick={openDraftSchedule} disabled={Boolean(busyAction)}>Open draft schedule</Button>
              : <Link className="btn btn-primary" to={`${LIST_PATH}/${id}/draft-schedule`}>{student.scheduleStatus === 'Processed' ? 'View finalized schedule / reopen' : 'Build draft schedule'}</Link>)}
            {back}
          </div>
        )}
      />

      {/* The same fact sheet as the Coordinator's student page: sections divided by rules, not separate cards. */}
      <div className="card detail-sheet">
        <SheetSection title="Status">
          <dl className="fact-grid">
            <Fact label="Workflow status"><WorkflowBadge status={student.workflowStatus} /></Fact>
            <Fact label="Blocking step">{show(student.blockingStep)}</Fact>
            <Fact label="Schedule status">{show(student.scheduleStatus)}</Fact>
            {isAdvisingStudent && <Fact label="Advising reason">{show(student.advisingReason)}</Fact>}
            {isAdvisingStudent && student.pendingRequestType && <Fact label="Pending request">{student.pendingRequestType}</Fact>}
            <Fact label="Last updated">{formatDate(student.updatedAt)}</Fact>
          </dl>
        </SheetSection>

        <SheetSection title="Academic record">
          <dl className="fact-grid">
            <Fact label="Faculty">{show(student.faculty)}</Fact>
            <Fact label="Major">{show(student.major)}</Fact>
            <Fact label="Current semester">{show(student.currentSemester)}</Fact>
            <Fact label="Study group">{show(student.studyGroup)}</Fact>
            <Fact label="GPA">
              {show(student.gpa?.toFixed(1))}
              <span className="fact-hint">0.7 best, 5.0 worst</span>
            </Fact>
            <Fact label="Academic standing">
              {student.academicStanding ? <Badge tone={standingTone(student.academicStanding)}>{student.academicStanding}</Badge> : '—'}
            </Fact>
            <Fact label="Enrollment">{show(sentenceCase(student.enrollmentStatus))}</Fact>
          </dl>
        </SheetSection>

        <SheetSection title="Credit hours">
          <dl className="fact-grid">
            <Fact label="Standard credit-hour allowance">{show(student.standardCreditHourAllowance)}</Fact>
            {(Number(student.gpa) >= 3.7 || student.academicStanding === 'Probation')
              && <Fact label="Maximum credit hours on probation">{show(student.creditHourAllowance)}</Fact>}
            <Fact label="Bachelor project eligible">{student.bachelorProjectEligible ? 'Yes' : 'No'}</Fact>
            {student.bachelorProjectSemester && <Fact label="Bachelor project">Added for the {student.bachelorProjectSemester} term</Fact>}
          </dl>
        </SheetSection>

        {isAdvisingStudent && probationInfo && (
          <SheetSection title="Probation">
            <dl className="fact-grid">
              <Fact label="Consecutive semesters on probation">{probationInfo.consecutiveProbationSemesters}</Fact>
              <Fact label="Evaluation cycle">{show(probationInfo.evaluationCycle)}</Fact>
              <Fact label="Termination warning required">
                <Badge tone={probationInfo.qualifiesForTerminationWarning ? 'warning' : 'success'}>
                  {probationInfo.qualifiesForTerminationWarning ? 'Yes, 2 or more semesters in a row' : 'No'}
                </Badge>
              </Fact>
              <Fact label="Warning email status">
                <Badge tone={probationInfo.alreadyWarnedForCycle ? 'info' : 'neutral'}>
                  {probationInfo.alreadyWarnedForCycle ? 'Sent for current cycle' : 'Not sent yet'}
                </Badge>
              </Fact>
            </dl>
            {isMyStudent && probationInfo.qualifiesForTerminationWarning && (
              <div className="toolbar is-flush mt-3">
                <Button variant="secondary" onClick={sendProbationWarning} disabled={probationInfo.alreadyWarnedForCycle}>
                  {probationInfo.alreadyWarnedForCycle ? 'Warning email already sent' : 'Send probation termination warning email'}
                </Button>
              </div>
            )}
          </SheetSection>
        )}

        {/* Your own students don't need a section about you; another Advisor's do. */}
        {isAdvisingStudent && !isMyStudent && (
          <SheetSection title="Advisor">
            {student.advisor ? (
              <>
                <dl className="fact-grid">
                  <Fact label="Name">{student.advisor.fullName}</Fact>
                  <Fact label="GUC email" className="is-span-2">{student.advisor.email}</Fact>
                </dl>
                <p className="text-muted text-small mt-3 mb-0">
                  Only they can open the draft schedule, add the bachelor project or request a mandatory-course removal.
                </p>
              </>
            ) : (
              <p className="text-muted m-0">No advisor assigned. Drafts and removal requests are made by the assigned advisor.</p>
            )}
          </SheetSection>
        )}

        <SheetSection title="Advisor history">
          {student.advisorHistory?.length
            ? <Table columns={historyColumns} rows={student.advisorHistory} />
            : <p className="text-muted m-0">No advisor changes recorded.</p>}
        </SheetSection>

        <SheetSection title="Related pages">
          <nav className="toolbar is-flush" aria-label="Student records">
            <Link className="btn btn-secondary" to={`${LIST_PATH}/${id}/schedule`}>Current schedule</Link>
            <Link className="btn btn-secondary" to={`${LIST_PATH}/${id}/history`}>Academic history</Link>
            <Link className="btn btn-secondary" to={`${LIST_PATH}/${id}/transcript`}>Transcript</Link>
            <Link className="btn btn-secondary" to={`${LIST_PATH}/${id}/mandatory-courses`}>Mandatory courses</Link>
            <Link className="btn btn-secondary" to={`${LIST_PATH}/${id}/graduation-plan`}>Graduation plan</Link>
            <Link className="btn btn-secondary" to={`${LIST_PATH}/${id}/roadmap`}>Graduation roadmap</Link>
          </nav>
        </SheetSection>
      </div>

      {isAdvisingStudent && isMyStudent && (
        <Card title="Advisor actions">
          <div className="toolbar is-flush">
            <Field as="select" label="Bachelor project term" name="projectSemester" value={projectSemester}
                   onChange={(event) => setProjectSemester(event.target.value)} disabled={!student.bachelorProjectEligible}>
              <option value="Winter">Winter</option>
              <option value="Spring">Spring</option>
            </Field>
            <Button variant="secondary" onClick={addBachelorProject}
                    disabled={!student.bachelorProjectEligible || student.bachelorProjectSemester === projectSemester || Boolean(busyAction)}
                    aria-describedby={student.bachelorProjectEligible ? undefined : "bachelor-project-reason"}>Add bachelor project</Button>
            <Link className="btn btn-secondary" to={`${LIST_PATH}/${id}/mandatory-course-removal`}>Request course removal</Link>
            <Link className="btn btn-secondary" to={`${LIST_PATH}/${id}/extra-hours-request`}>Request extra hours</Link>
          </div>
          {!student.bachelorProjectEligible && (
            <p id="bachelor-project-reason" className="text-muted text-small mt-3 mb-0">
              The bachelor project can be added once the student meets its eligibility requirements.
            </p>
          )}
        </Card>
      )}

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
                      {TYPE_LABELS[item.type] || item.type}: {describePreference(item)}
                    </li>
                  ))}
                </ol>
              ) : <p className="text-muted">The student submitted no preference items.</p>}
              {draftPreferences.note && <p className="mb-0">Note: {draftPreferences.note}</p>}
            </>
          )}
        </Card>
      )}
      {draftPreview && (
        <>
          <Card title="Draft schedule preview">
            <p className="text-muted mt-0">
              <Badge tone="info">{draftPreview.status}</Badge>{' '}
              {draftPreview.courses.length} course{draftPreview.courses.length === 1 ? '' : 's'},{' '}
              {draftPreview.courses.reduce((sum, course) => sum + course.creditHours, 0)} credit hours.
              Use Build draft schedule to change courses or groups.
            </p>
            <Table columns={[
              { key: 'courseCode', header: 'Course code' },
              { key: 'courseName', header: 'Course name' },
              { key: 'creditHours', header: 'Credit hours' },
              { key: 'groups', header: 'Groups', render: (c) => (c.assignedSlots.length ? `${c.assignedSlots.length} session${c.assignedSlots.length === 1 ? '' : 's'} assigned` : <Badge tone="warning">Not assigned</Badge>) },
            ]} rows={draftPreview.courses.map((c) => ({ ...c, id: c.courseCode }))} empty="No courses have been added yet." />
            {draftPreview.bachelorProject && (
              <p className="mb-0">
                Bachelor project ({draftPreview.bachelorProject.courseCode}, {draftPreview.bachelorProject.semester} term):{' '}
                <Badge tone="warning">{draftPreview.bachelorProject.approvalStatus}</Badge>{' '}
                <Badge tone="warning">{draftPreview.bachelorProject.paymentStatus}</Badge>
              </p>
            )}
          </Card>
          {draftPreview.courses.length > 0 && <DraftSchedulePreview courses={draftPreview.courses} bachelorProject={draftPreview.bachelorProject} />}
        </>
      )}
    </>
  );
}
