import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader, Card, DetailCard, Alert, Badge, Button, Field, StudentTypeBadge, WorkflowBadge, formatDateTime } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { useToast } from '../../../feedback/ToastContext';
import { useAuth } from '../../../context/AuthContext';
import { ROLE_PATHS } from '../../roleConfig';

// Req 9 - Coordinator, Administrator: details of the student picked from the list.
// Route: <role>/students/:studentId  (the list sends the student's database id)


const show = (value) => (value === undefined || value === null || value === '' ? '—' : value);

function Row({ label, children }) {
  return (
    <>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </>
  );
}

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

  return (
    <>
      <PageHeader
        title={student ? student.fullName : 'Student details'}
        subtitle={student ? `${show(student.studentId)} · ${student.email}` : undefined}
        meta={student && (
          <>
            <StudentTypeBadge type={student.studentType} />
            <Badge tone={accountActive ? 'success' : 'danger'}>{accountActive ? 'Active account' : 'Inactive account'}</Badge>
            {student.academicStanding && <Badge tone={standingTone}>{student.academicStanding}</Badge>}
            <WorkflowBadge status={student.workflowStatus} />
          </>
        )}
        actions={<Link className="btn btn-secondary" to={`${base}/students`}>Back to students</Link>}
      />

      {loading && <Alert>Loading student…</Alert>}
      {error && <Alert kind="error">{error}</Alert>}
      {graduationPlanError && <Alert kind="error">{graduationPlanError}</Alert>}

      {student && (
        <>
          {/* Packed columns: cards of different heights leave no empty gaps (same layout as the home pages). */}
          <div className="home-grid">
            <DetailCard title="Personal">
              <dl className="details-list">
                <Row label="Full name">{student.fullName}</Row>
                <Row label="GUC email">{student.email}</Row>
                <Row label="Student ID">{show(student.studentId)}</Row>
                <Row label="Student type"><StudentTypeBadge type={student.studentType} /></Row>
                <Row label="Account">
                  <Badge tone={accountActive ? 'success' : 'danger'}>{student.accountStatus}</Badge>
                </Row>
              </dl>
            </DetailCard>

            <DetailCard title="Academic">
              <dl className="details-list">
                <Row label="Faculty">{show(student.faculty)}</Row>
                <Row label="Major">{show(student.major)}</Row>
                <Row label="Current semester">{show(student.currentSemester)}</Row>
                <Row label="Study group">{show(student.studyGroup)}</Row>
                <Row label="GPA (0.7 best, 5.0 worst)">{show(student.gpa?.toFixed(1))}</Row>
                <Row label="Academic standing">
                  {student.academicStanding ? <Badge tone={standingTone}>{student.academicStanding}</Badge> : '—'}
                </Row>
                <Row label="Enrollment">{show(student.enrollmentStatus)}</Row>
                <Row label="Standard credit-hour allowance">{show(student.standardCreditHourAllowance)}</Row>
                {(Number(student.gpa) >= 3.7 || student.academicStanding === 'Probation')
                  && <Row label="Maximum credit hours on probation">{show(student.creditHourAllowance)}</Row>}
                <Row label="Bachelor project eligible">{show(student.bachelorProjectEligible ? 'Yes' : 'No')}</Row>
                {student.bachelorProjectSemester && <Row label="Bachelor project">Added for the {student.bachelorProjectSemester} term</Row>}
              </dl>
            </DetailCard>

            {isAdvising && (
              <DetailCard title="Advisor">
                {student.advisor ? (
                  <dl className="details-list">
                    <Row label="Name">{student.advisor.fullName}</Row>
                    <Row label="GUC email">{student.advisor.email}</Row>
                  </dl>
                ) : (
                  <p className="text-muted m-0">No advisor assigned</p>
                )}
              </DetailCard>
            )}

            <DetailCard title="Workflow">
              <dl className="details-list">
                <Row label="Workflow status"><WorkflowBadge status={student.workflowStatus} /></Row>
                <Row label="Advising reason">{show(student.advisingReason)}</Row>
                <Row label="Schedule status">{show(student.scheduleStatus)}</Row>
                <Row label="Blocking step">{show(student.blockingStep)}</Row>
                <Row label="Last updated">{formatDateTime(student.updatedAt)}</Row>
              </dl>
            </DetailCard>
          </div>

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
                <Button type="submit" disabled={!groupId || assigning}>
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
                    <Button type="submit" disabled={addingProject || student.bachelorProjectSemester === projectSemester}>{addingProject ? 'Adding…' : 'Add bachelor project'}</Button>
                  </form>
                </>
              )}
            </Card>
          )}

          <Card title="Related pages">
            <div className="toolbar is-flush">
              <Link className="btn btn-secondary" to={`${base}/students/${student.id}/schedule`}>View current schedule</Link>
              {isAdvising && <Link className="btn btn-secondary" to={`${base}/students/${student.id}/schedule-history`}>Schedule history</Link>}
              {user.role === 'Administrator' && (
                <Link className="btn btn-primary" to={`${base}/students/${student.id}/account`}>Manage account</Link>
              )}
              {user.role === 'Coordinator' && (
                <>
                  <Link className="btn btn-secondary" to={`${base}/students/${student.id}/history`}>Academic history</Link>
                  <Link className="btn btn-secondary" to={`${base}/students/${student.id}/transcript`}>Transcript</Link>
                  {hasGraduationPlan && (
                    <Link className="btn btn-primary" to={`${base}/students/${student.id}/graduation-plan`}>View graduation plan</Link>
                  )}
                </>
              )}
              {user.role === 'Coordinator' && isAdvising && (
                <>
                  <Link className="btn btn-secondary" to={`${base}/students/${student.id}/preferences`}>Scheduling preferences</Link>
                  <Link className="btn btn-secondary" to={`${base}/students/${student.id}/mandatory-courses`}>Mandatory courses</Link>
                  <Link className="btn btn-primary" to={`${base}/students/${student.id}/draft-schedule`}>{student.scheduleStatus === 'Processed' ? 'View finalized schedule / reopen' : 'Build draft schedule'}</Link>
                </>
              )}
            </div>
          </Card>
        </>
      )}
    </>
  );
}
