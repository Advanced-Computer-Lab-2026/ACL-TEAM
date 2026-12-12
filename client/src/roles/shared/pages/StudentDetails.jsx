import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader, Card, Alert, Badge, Button, Field, ConfirmDialog, StudentTypeBadge, WorkflowBadge, SheetSection, Fact, formatDateTime, PageLoader } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { useToast } from '../../../feedback/ToastContext';
import { useAuth } from '../../../context/AuthContext';
import { ROLE_PATHS } from '../../roleConfig';

// Req 9 - Coordinator, Administrator: details of the student picked from the list.
// Route: <role>/students/:studentId  (the list sends the student's database id)


const show = (value) => (value === undefined || value === null || value === '' ? '—' : value);

const sentenceCase = (value) => (value ? value.charAt(0).toUpperCase() + value.slice(1) : value);


export default function StudentDetails() {
  const { studentId } = useParams();
  const { user } = useAuth();
  const base = ROLE_PATHS[user.role];

  const [student, setStudent] = useState(null);
  const [hasGraduationPlan, setHasGraduationPlan] = useState(false);
  const [graduationPlanError, setGraduationPlanError] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [groups, setGroups] = useState([]);
  const [groupId, setGroupId] = useState('');
  const [assignmentError, setAssignmentError] = useState('');
  const toast = useToast();
  const [assigning, setAssigning] = useState(false);
  const [projectSemester, setProjectSemester] = useState('Winter');
  const [addingProject, setAddingProject] = useState(false);
  const [confirmingAccess, setConfirmingAccess] = useState(false);
  const [savingAccess, setSavingAccess] = useState(false);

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
    let cancelled = false;
    setHasGraduationPlan(false);
    setGraduationPlanError('');
    if (user.role !== 'Coordinator' || !isAdvising) return () => { cancelled = true; };

    api.get(`/graduation-plans/${encodeURIComponent(studentId)}/view`)
      .then(() => { if (!cancelled) setHasGraduationPlan(true); })
      .catch((requestError) => {
        if (cancelled || requestError.response?.status === 404) return;
        setGraduationPlanError(requestError.response?.data?.message || 'Could not check for a graduation plan.');
      });
    return () => { cancelled = true; };
  }, [isAdvising, studentId, user.role]);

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
    try {
      const { data } = await api.put(`/standard-schedule-groups/${groupId}/students/${student.id}`);
      toast.success(data.message);
      setStudent((current) => ({ ...current, studyGroup: data.student.studyGroup, standardScheduleGroup: data.student.standardScheduleGroup, scheduleStatus: data.student.scheduleStatus, workflowStatus: data.student.workflowStatus }));
      // Reload so the workflow status, blocking step and last update shown here match the server.
      api.get(`/students/${encodeURIComponent(studentId)}`).then(({ data: fresh }) => setStudent(fresh)).catch(() => {});
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not assign the standard schedule group'));
    } finally {
      setAssigning(false);
    }
  };

  // Req 60 - the Coordinator can also add the bachelor project to an eligible advising student's schedule.
  const addBachelorProject = async (event) => {
    event.preventDefault();
    setAddingProject(true);
    try {
      const { data } = await api.post(`/students/${encodeURIComponent(student.id)}/bachelor-project`, { semester: projectSemester });
      toast.success(data.message);
      api.get(`/students/${encodeURIComponent(studentId)}`).then(({ data: fresh }) => setStudent(fresh)).catch(() => {});
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not add the bachelor project'));
    } finally {
      setAddingProject(false);
    }
  };

  const standingTone = student?.academicStanding === 'Probation' ? 'warning' : 'success';
  const accountActive = student?.accountStatus === 'active';

  // Req 10 - the Administrator switches the student's login access on or off, after a confirmation
  // that says whether the student will be able to use their account.
  const changeAccess = async () => {
    setSavingAccess(true);
    try {
      const { data } = await api.patch(`/users/${student.id}/status`, { isActive: !accountActive });
      setStudent((current) => ({ ...current, accountStatus: data.account.isActive ? 'active' : 'inactive' }));
      toast.success(data.message);
      setConfirmingAccess(false);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not update the account status'));
    } finally {
      setSavingAccess(false);
    }
  };

  // One primary action, chosen by what this role comes to the page to do.
  let primaryAction = null;
  if (student && user.role === 'Coordinator' && isAdvising) {
    primaryAction = (
      <Link className="btn btn-primary" to={`${base}/students/${student.id}/draft-schedule`}>
        {student.scheduleStatus === 'Processed' ? 'View finalized schedule / reopen' : 'Build draft schedule'}
      </Link>
    );
  }

  return (
    <>
      <PageHeader
        title={student ? student.fullName : 'Student details'}
        subtitle={student ? `${show(student.studentId)} · ${student.email}` : undefined}
        meta={student && (
          <>
            <StudentTypeBadge type={student.studentType} />
            <Badge tone={accountActive ? 'success' : 'danger'}>{accountActive ? 'Active account' : 'Deactivated account'}</Badge>
          </>
        )}
        actions={(
          <div className="toolbar is-flush">
            {primaryAction}
            <Link className="btn btn-secondary" to={`${base}/students`}>Back to students</Link>
          </div>
        )}
      />

      {loading && <PageLoader>Loading student…</PageLoader>}
      {error && <Alert kind="error">{error}</Alert>}
      {graduationPlanError && <Alert kind="error">{graduationPlanError}</Alert>}

      {student && (
        <>
          {/* One surface for the facts about this student: sections are divided by rules, not boxed in separate cards. */}
          <div className="card detail-sheet">
            <SheetSection title="Status">
              <dl className="fact-grid">
                <Fact label="Workflow status"><WorkflowBadge status={student.workflowStatus} /></Fact>
                <Fact label="Blocking step">{show(student.blockingStep)}</Fact>
                <Fact label="Schedule status">{show(student.scheduleStatus)}</Fact>
                {isAdvising && <Fact label="Advising reason">{show(student.advisingReason)}</Fact>}
                <Fact label="Last updated">{formatDateTime(student.updatedAt)}</Fact>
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
                  {student.academicStanding ? <Badge tone={standingTone}>{student.academicStanding}</Badge> : '—'}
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

            {isAdvising && (
              <SheetSection title="Advisor">
                {student.advisor ? (
                  <dl className="fact-grid">
                    <Fact label="Name">{student.advisor.fullName}</Fact>
                    <Fact label="GUC email" className="is-span-2">{student.advisor.email}</Fact>
                  </dl>
                ) : (
                  <p className="text-muted m-0">No advisor assigned</p>
                )}
              </SheetSection>
            )}

            <SheetSection title="Related pages">
              <nav className="toolbar is-flush" aria-label="Related pages">
                <Link className="btn btn-secondary" to={`${base}/students/${student.id}/schedule`}>View current schedule</Link>
                {isAdvising && <Link className="btn btn-secondary" to={`${base}/students/${student.id}/schedule-history`}>Schedule history</Link>}
                {user.role === 'Coordinator' && (
                  <>
                    <Link className="btn btn-secondary" to={`${base}/students/${student.id}/history`}>Academic history</Link>
                    <Link className="btn btn-secondary" to={`${base}/students/${student.id}/transcript`}>Transcript</Link>
                    <Link className="btn btn-secondary" to={`${base}/students/${student.id}/roadmap`}>Graduation roadmap</Link>
                    {hasGraduationPlan && (
                      <Link className="btn btn-secondary" to={`${base}/students/${student.id}/graduation-plan`}>View graduation plan</Link>
                    )}
                  </>
                )}
                {user.role === 'Coordinator' && isAdvising && (
                  <>
                    <Link className="btn btn-secondary" to={`${base}/students/${student.id}/mandatory-courses`}>Mandatory courses</Link>
                  </>
                )}
              </nav>
            </SheetSection>

            {user.role === 'Administrator' && (
              <SheetSection title="Access">
                <div className="access-row">
                  <button type="button" role="switch" aria-checked={accountActive} aria-label="Account access"
                          className="access-switch" disabled={savingAccess} onClick={() => setConfirmingAccess(true)}>
                    <span className="access-switch-track" aria-hidden="true"><span className="access-switch-thumb" /></span>
                    <span>{accountActive ? 'Active' : 'Deactivated'}</span>
                  </button>
                  <p className="text-muted m-0">
                    {accountActive ? `${student.fullName} can log in to their account.` : `${student.fullName} cannot log in to their account.`}
                  </p>
                </div>
              </SheetSection>
            )}
          </div>

          <ConfirmDialog
            open={confirmingAccess}
            title={accountActive ? `Deactivate ${student.fullName}'s account?` : `Activate ${student.fullName}'s account?`}
            message={accountActive
              ? `${student.fullName} will no longer be able to log in to their account. Their academic, scheduling and audit history is kept, and you can activate the account again at any time.`
              : `${student.fullName} will be able to log in to their account again.`}
            confirmLabel={accountActive ? 'Yes, deactivate' : 'Yes, activate'}
            confirmVariant={accountActive ? 'danger' : 'primary'}
            busyLabel="Saving…"
            busy={savingAccess}
            onConfirm={changeAccess}
            onCancel={() => setConfirmingAccess(false)}
          />

          {user.role === 'Coordinator' && isNormal && (
            <Card title="Standard schedule group">
              {assignmentError && <Alert kind="error">{assignmentError}</Alert>}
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
                <Button loading={assigning} type="submit" disabled={!groupId || assigning}>
                  {assigning ? 'Assigning…' : student.standardScheduleGroup === groupId ? 'Reassign group' : 'Assign group'}
                </Button>
              </form>
              {!groups.length && <p className="text-muted m-0">No published group matches this student&apos;s major and semester.</p>}
            </Card>
          )}

          {user.role === 'Coordinator' && isAdvising && (
            <Card title="Bachelor project">
              {!student.bachelorProjectEligible ? (
                <p className="text-muted m-0">This student is not eligible for the bachelor project yet.</p>
              ) : (
                <>
                  <p className="text-muted mt-0">
                    {student.bachelorProjectSemester
                      ? `The project is on the draft for the ${student.bachelorProjectSemester} term. Choose another term to move it.`
                      : 'Add the project to the draft schedule. With it, at most two core and two humanities courses are allowed, and it follows the extra-hours approval flow.'}
                  </p>
                  <form className="toolbar is-flush" onSubmit={addBachelorProject}>
                    <Field as="select" name="projectSemester" label="Bachelor project term" value={projectSemester}
                           onChange={(event) => setProjectSemester(event.target.value)} disabled={addingProject}>
                      <option value="Winter">Winter</option>
                      <option value="Spring">Spring</option>
                    </Field>
                    <Button loading={addingProject} type="submit" disabled={addingProject || student.bachelorProjectSemester === projectSemester}>{addingProject ? 'Adding…' : 'Add bachelor project'}</Button>
                  </form>
                </>
              )}
            </Card>
          )}
        </>
      )}
    </>
  );
}
