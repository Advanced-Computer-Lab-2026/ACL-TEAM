import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api, { getErrorMessage } from '../../../api';
import { Alert, Badge, Button, ConfirmDialog, EmptyState, Field, FormDialog, MenuIcon, PageHeader, StatGrid, StudentTypeBadge, Table, WorkflowBadge, ExpandableSearch, FilterPanel, formatDate, formatDateTime } from '../../../ui';
import { useToast, withToast } from '../../../feedback/ToastContext';

const base = '/coordinator';
const groupOptions = { studentType: 'Student type', requestType: 'Request type', advisor: 'Advisor' };
const countLabel = (count, label) => `${count} ${label}${count === 1 ? '' : 's'}`;
const sentence = (text) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : text);
const DAY = 86400000;
// Request types the Coordinator decides.
const decisionTypes = new Set(['slot_change', 'removal', 'approval', 'exit_exam', 'graduation_plan']);
const priorityOptions = { overdue: 'Overdue', attention: 'Needs attention', normal: 'On track', completed: 'Completed' };
const priorityRank = { overdue: 0, attention: 1, normal: 2, completed: 3 };
const sortOptions = { priority: 'Priority', due: 'Due date', name: 'Student name' };
const activityLabels = { draft: 'Draft schedule', group_swap: 'Group swap', review: 'Schedule review', approval: 'Extra-hours decision',
  settlement: 'Settlement', processing: 'Schedule processing' };

// Due date, priority and next action, derived from the student's records and the current term; nothing is
// stored. The due date is the term's advising deadline (advising students) or swap deadline (normal students),
// and counts as met until the end of that day.
function withUrgency(student, term, now) {
  const decisions = student.requests.filter((request) => request.pending && decisionTypes.has(request.type));
  const done = student.complete && !student.needsAction;
  const deadline = term?.[student.studentType === 'Advising Student' ? 'advisingDeadline' : 'swapDeadline'];
  const dueAt = !done && deadline ? new Date(deadline).getTime() : null;
  const dueEnd = dueAt === null ? null : dueAt + DAY;
  const overdue = dueEnd !== null && student.needsAction && now > dueEnd;
  const step = student.blockingStep || '';
  const yours = decisions.length > 0 || step.startsWith('Coordinator must ');
  const priority = done ? 'completed' : overdue ? 'overdue' : yours ? 'attention' : 'normal';
  let nextAction = 'None';
  if (decisions.length) nextAction = `Decide ${countLabel(decisions.length, 'request')}`;
  else if (step.startsWith('Coordinator must ')) nextAction = sentence(step.replace('Coordinator must ', ''));
  else if (step.startsWith('Advisor')) nextAction = 'Waiting on the Advisor';
  else if (/swap partner/.test(step)) nextAction = 'Waiting on a swap partner';
  else if (step || student.needsAction) nextAction = 'Waiting on the student';
  return { ...student, decisions, dueAt, overdue, priority, nextAction, yours,
    daysLeft: dueEnd === null ? null : Math.floor((dueEnd - now) / DAY),
    overdueDays: overdue ? Math.ceil((now - dueEnd) / DAY) : 0 };
}

function DueDate({ student }) {
  if (student.priority === 'completed') {
    return <span className="pending-work-due-note is-completed"><span className="pending-work-dot" aria-hidden="true" />Completed</span>;
  }
  if (student.dueAt === null) return <span className="text-muted">No deadline</span>;
  const date = formatDate(student.dueAt);
  if (student.overdue) {
    return (
      <>
        <span className="pending-work-due">{date}</span>
        <span className="pending-work-due-note"><Badge tone="danger">{countLabel(student.overdueDays, 'day')} overdue</Badge></span>
      </>
    );
  }
  return (
    <>
      <span className="pending-work-due">{date}</span>
      <span className={`pending-work-due-note is-${student.priority}`}><span className="pending-work-dot" aria-hidden="true" />
        {student.daysLeft === 0 ? 'Due today' : `${countLabel(student.daysLeft, 'day')} left`}</span>
    </>
  );
}

// Where a request's full record lives, if it has its own page.
function detailsPath(request, student) {
  if (request.type === 'removal' && request.reference) return `${base}/mandatory-course-removal-requests/${request.reference}`;
  if (['approval', 'settlement'].includes(request.type) && request.reference) return `${base}/extra-hours-requests/${request.reference}`;
  if (request.type === 'slot_change') return `${base}/slot-changes`;
  if (['exit_exam', 'graduation_plan'].includes(request.type)) return `${base}/students/${student._id}/graduation-plan`;
  return null;
}

// Approve and Reject here for the requests whose decision needs no more than a note. A slot change
// can only be approved for the session the student picked. Exit-exam requests and graduation plans
// keep their own review form below.
function canDecideHere(request) {
  if (!request.pending || !request.reference) return false;
  if (request.type === 'slot_change') return Boolean(request.requestedSlot);
  return ['removal', 'approval'].includes(request.type);
}

function RequestActions({ request, student, onDecide }) {
  const to = detailsPath(request, student);
  const decide = canDecideHere(request);
  if (!decide && !to) return null;
  const subject = `${request.label} for ${student.fullName}`;
  return (
    <div className="pending-work-request-actions">
      {decide && <>
        <Button aria-label={`Approve ${subject}`} onClick={() => onDecide({ request, student, outcome: 'Approved' })}>Approve</Button>
        <Button variant="danger" aria-label={`Reject ${subject}`} onClick={() => onDecide({ request, student, outcome: 'Rejected' })}>Reject</Button>
      </>}
      {to && <Link className="btn btn-secondary" to={to}>View details</Link>}
    </div>
  );
}

// An exit-exam request's own record knows a decision before the workflow summary is rebuilt.
function RequestStatus({ request, exitExamRequest }) {
  const status = (request.type === 'exit_exam' && exitExamRequest?.status) || request.status;
  return <Badge tone={status === request.status && request.pending || status === 'Pending' ? 'warning' : 'neutral'}>{status}</Badge>;
}

function StudentDetail({ id, student, reviewActions, exitExamRequestsById, graduationPlansById, onDecide }) {
  // Requests waiting for the Coordinator come first.
  const requests = [...student.requests].sort((a, b) =>
    Number(b.pending && decisionTypes.has(b.type)) - Number(a.pending && decisionTypes.has(a.type)));
  return (
    <section id={id} className="pending-work-detail" aria-label={`Details for ${student.fullName}`}>
      <div>
        <h3>Requests</h3>
        {!requests.length ? <p className="text-muted">No requests recorded.</p> : (
          <ul className="pending-work-request-list">{requests.map((request, index) => (
            <li key={`${request.type}-${request.reference || index}`}>
              <div className="pending-work-request-head">
                <strong>{request.label}</strong><RequestStatus request={request} exitExamRequest={exitExamRequestsById.get(String(request.reference))} />
                {request.pending && decisionTypes.has(request.type) && <span className="pending-work-yours">Needs your decision</span>}
              </div>
              <p className="text-small">{request.description}</p>
              {(request.submittedAt || (request.reason && !request.description?.includes(request.reason))) && (
                <dl className="pending-work-request-facts">
                  {request.submittedAt && <div><dt>Submitted</dt><dd>{formatDateTime(request.submittedAt)}</dd></div>}
                  {request.reason && !request.description?.includes(request.reason) && <div><dt>Reason</dt><dd>{request.reason}</dd></div>}
                </dl>
              )}
              <RequestActions request={request} student={student} onDecide={onDecide} />
              <RequestReview
                request={request}
                exitExamRequest={exitExamRequestsById.get(String(request.reference))}
                graduationPlan={graduationPlansById.get(String(request.reference))}
                actions={reviewActions}
                showReason={!exitExamRequestsById.get(String(request.reference))?.reason || !request.description?.includes(exitExamRequestsById.get(String(request.reference)).reason)}
              />
            </li>
          ))}</ul>
        )}
      </div>
      <div className="pending-work-detail-side">
        <h3>Advisor</h3>
        <p><AdvisorCell student={student} /></p>
        <h3>Recent activity</h3>
        {student.activity?.length ? (
          <ol className="pending-work-activity">{student.activity.map((event, index) => (
            <li key={`${event.kind}-${event.at || index}`}>
              <span>{activityLabels[event.kind] || sentence(event.kind)} · {sentence(event.state)}</span>
              {event.at && <time className="text-muted text-small" dateTime={event.at}>{formatDateTime(event.at)}</time>}
            </li>
          ))}</ol>
        ) : <p className="text-muted">No recorded actions yet.</p>}
      </div>
    </section>
  );
}

// Name and ID on one line. The type pill is left out when the rows are already grouped by student type.
function StudentIdentity({ student, showType }) {
  return (
    <>
      <span className="pending-work-identity">
        <Link className="pending-work-name" to={`${base}/students/${student._id}`}>{student.fullName}</Link>
        <span className="text-muted text-small">{student.studentId || student.email}</span>
        {(student.isActive === false || student.enrollmentStatus === 'inactive') && <Badge tone="danger">Inactive</Badge>}
      </span>
      {showType && <span className="pending-work-meta"><StudentTypeBadge type={student.studentType} /></span>}
    </>
  );
}

// "Unassigned" is a state, so it reads as text; the link under it says where it goes.
function AdvisorCell({ student }) {
  if (student.advisor?.fullName) return student.advisor.fullName;
  return (
    <>
      <span className="text-muted">Unassigned</span>
      <Link className="pending-work-assign" to={`${base}/advisors`}>Assign advisor</Link>
    </>
  );
}

const canReview = (request, exitExamRequest, graduationPlan) => request.pending
  && (request.type === 'exit_exam' ? Boolean(exitExamRequest) && (exitExamRequest.status || 'Pending') === 'Pending' : request.type === 'graduation_plan' && Boolean(graduationPlan));

// showReason: false where the request's description already quotes the reason.
function RequestReview({ request, exitExamRequest, graduationPlan, actions, showReason = true }) {
  if (!canReview(request, exitExamRequest, graduationPlan)) return null;

  if (request.type === 'exit_exam') {
    return (
      <div className="mt-3">
        {showReason && <p><strong>{exitExamRequest.courseCode}</strong> · {exitExamRequest.reason}</p>}
        <Field
          as="textarea"
          label={`Response note for ${exitExamRequest.courseCode}`}
          name={`exit-exam-response-${exitExamRequest._id}`}
          value={actions.exitExamNotes[exitExamRequest._id] || ''}
          required
          minLength={3}
          maxLength={1000}
          onChange={(event) => actions.setExitExamNotes((current) => ({
            ...current,
            [exitExamRequest._id]: event.target.value,
          }))}
          hint="A response note is required for either decision."
        />
        <div className="toolbar">
          <Button loading={actions.decidingExitExam === exitExamRequest._id}
            onClick={() => actions.decideExitExamRequest(exitExamRequest, 'Approved')}
            disabled={actions.decidingExitExam === exitExamRequest._id
              || String(actions.exitExamNotes[exitExamRequest._id] || '').trim().length < 3}
          >
            {actions.decidingExitExam === exitExamRequest._id ? 'Saving decision…' : 'Approve request'}
          </Button>
          <Button
            variant="danger"
            onClick={() => actions.decideExitExamRequest(exitExamRequest, 'Rejected')}
            disabled={actions.decidingExitExam === exitExamRequest._id
              || String(actions.exitExamNotes[exitExamRequest._id] || '').trim().length < 3}
          >
            Reject request
          </Button>
        </div>
      </div>
    );
  }

  if (request.type === 'graduation_plan') {
    const TermHeading = actions.termHeading || 'h4';
    return (
      <div className="mt-3">
        <details>
          <summary>Review planned terms</summary>
          {graduationPlan.terms?.map((term) => (
            <section key={`${graduationPlan._id}-${term.academicYear}-${term.name}`} className="mt-3">
              <TermHeading>{term.name} {term.academicYear}</TermHeading>
              <ul>
                {(term.courses || []).map((course) => (
                  <li key={course.code}>{course.code} — {course.name} ({course.creditHours} credits)</li>
                ))}
              </ul>
            </section>
          ))}
        </details>
        <p>{graduationPlan.remainingCourseCount} remaining courses · {graduationPlan.totalCreditHours} planned credit hours</p>
        <Field
          as="textarea"
          label={`Response note for ${graduationPlan.student?.fullName || 'this student'}'s graduation plan`}
          name={`graduation-plan-response-${graduationPlan._id}`}
          value={actions.graduationPlanNotes[graduationPlan._id] || ''}
          required
          minLength={3}
          maxLength={1000}
          onChange={(event) => actions.setGraduationPlanNotes((current) => ({
            ...current,
            [graduationPlan._id]: event.target.value,
          }))}
          hint="Acceptance confirms that the remaining requirements can be completed within one year. A note is required for either decision."
        />
        <div className="toolbar">
          <Button loading={actions.decidingGraduationPlan === graduationPlan._id}
            onClick={() => actions.decideGraduationPlan(graduationPlan, 'Accepted')}
            disabled={actions.decidingGraduationPlan === graduationPlan._id
              || String(actions.graduationPlanNotes[graduationPlan._id] || '').trim().length < 3}
          >
            {actions.decidingGraduationPlan === graduationPlan._id ? 'Saving decision…' : 'Accept plan'}
          </Button>
          <Button
            variant="danger"
            onClick={() => actions.decideGraduationPlan(graduationPlan, 'Rejected')}
            disabled={actions.decidingGraduationPlan === graduationPlan._id
              || String(actions.graduationPlanNotes[graduationPlan._id] || '').trim().length < 3}
          >
            Reject plan
          </Button>
        </div>
      </div>
    );
  }

  return null;
}

// A task row shows the step that task waits on; the student's own blocking step can belong to another request.
const taskSteps = {
  slot_change: 'Coordinator must decide the slot-change request',
  removal: 'Coordinator must decide the mandatory-course removal request',
  approval: 'Coordinator must decide the extra-hours request',
  exit_exam: 'Coordinator must decide the exit-exam request',
  graduation_plan: 'Coordinator must review the graduation plan',
};
const waitingSteps = {
  settlement: 'Student must choose a payment option',
  review: 'Student must review the draft schedule',
  processing: 'Advisor must process the schedule',
  group_swap: 'Waiting for a matching swap partner',
};
const blockingStepOf = ({ student, request }) => {
  if (request.pending) {
    if (['Pending', 'Submitted'].includes(request.status) && taskSteps[request.type]) return taskSteps[request.type];
    if (request.type === 'approval' && request.status === 'Rejected') return 'Advisor must revise the rejected extra-hours request';
    if (request.type === 'draft' && request.description) return request.description;
    if (waitingSteps[request.type]) return waitingSteps[request.type];
  }
  return student.blockingStep || request.description || 'Review this request';
};

// The review form (reason, planned terms, note, decision) opens in a dialog, so the column stays one short entry per task.
function TaskRows({ tasks, reviewActions, exitExamRequestsById, graduationPlansById, showType, showLabel }) {
  const [limit, setLimit] = useState(20);
  const [reviewingKey, setReviewingKey] = useState(null);
  const recordsOf = ({ request }) => ({
    exitExamRequest: exitExamRequestsById.get(String(request.reference)),
    graduationPlan: graduationPlansById.get(String(request.reference)),
  });
  const reviewing = tasks.find((task) => task.key === reviewingKey);
  const reviewRecords = reviewing && recordsOf(reviewing);
  const reviewOpen = Boolean(reviewing && canReview(reviewing.request, reviewRecords.exitExamRequest, reviewRecords.graduationPlan));
  const busy = Boolean(reviewOpen && (reviewActions.decidingExitExam || reviewActions.decidingGraduationPlan));
  const columns = [
    { key: 'student', header: 'Student', render: ({ student }) => <StudentIdentity student={student} showType={showType} /> },
    {
      key: 'task', header: 'Pending task',
      render: (task) => {
        const { exitExamRequest, graduationPlan } = recordsOf(task);
        const detail = task.request.type === 'graduation_plan' && graduationPlan
          ? `${countLabel(graduationPlan.remainingCourseCount, 'remaining course')} · ${graduationPlan.totalCreditHours} planned credit hours`
          : task.request.description;
        return (
          <>
            {showLabel && <strong className="pending-work-task-label">{task.request.label}</strong>}<Badge tone="warning">{task.request.status}</Badge>
            {detail && detail !== blockingStepOf(task) && <p className="text-small pending-work-task-description">{detail}</p>}
            {canReview(task.request, exitExamRequest, graduationPlan) && (
              <div className="pending-work-review">
                <Button variant="secondary" aria-label={`Review ${task.request.label} for ${task.student.fullName}`}
                  onClick={() => setReviewingKey(task.key)}>Review</Button>
              </div>
            )}
          </>
        );
      },
    },
    { key: 'blockingStep', header: 'Blocking step', render: blockingStepOf },
    { key: 'advisor', header: 'Advisor', render: ({ student }) => <AdvisorCell student={student} /> },
    {
      key: 'followUp', header: 'Follow up',
      render: ({ student, request }) => (request.type === 'removal' && request.reference
        ? <Link to={`${base}/mandatory-course-removal-requests/${request.reference}`}>Open request</Link>
        : '—'),
    },
  ];
  return (
    <>
      <Table label="Pending tasks" className="pending-work-table-wrap" tableClassName="pending-work-table pending-work-task-table"
        columns={columns} rows={tasks.slice(0, limit)} rowKey={(task) => task.key} />
      {tasks.length > limit && <div className="pending-work-more"><Button variant="secondary" onClick={() => setLimit((number) => number + 20)}>
        Show more tasks ({tasks.length - limit} remaining)
      </Button></div>}
      <FormDialog open={reviewOpen} busy={busy} onClose={() => setReviewingKey(null)}
        title={reviewing ? `${reviewing.request.label}: ${reviewing.student.fullName}` : ''}>
        {reviewOpen && (
          <RequestReview request={reviewing.request} exitExamRequest={reviewRecords.exitExamRequest}
            graduationPlan={reviewRecords.graduationPlan} actions={{ ...reviewActions, termHeading: 'h3' }} />
        )}
      </FormDialog>
    </>
  );
}

function StudentRows({ students, reviewActions, exitExamRequestsById, graduationPlansById, onDecide }) {
  const [limit, setLimit] = useState(20);
  const [open, setOpen] = useState(() => new Set());
  const toggle = (studentId) => setOpen((current) => {
    const next = new Set(current);
    if (next.has(studentId)) next.delete(studentId); else next.add(studentId);
    return next;
  });
  const detailId = (student) => `pending-work-detail-${student._id}`;
  const columns = [
    { key: 'student', header: 'Student', render: (student) => <StudentIdentity student={student} /> },
    { key: 'studentType', header: 'Student type', render: (student) => <StudentTypeBadge type={student.studentType} short /> },
    { key: 'workflowStatus', header: 'Workflow status', render: (student) => <WorkflowBadge status={student.workflowStatus} /> },
    { key: 'blockingStep', header: 'Blocking step', render: (student) => student.blockingStep || <span className="text-muted">None</span> },
    {
      key: 'requests', header: 'Pending requests',
      render: (student) => (student.pendingCount ? (
        <>
          <span>{student.pendingCount} awaiting</span>
          <span className="text-muted text-small pending-work-meta">{countLabel(student.requests.length, 'recorded item')}</span>
        </>
      ) : <span className="text-muted">{student.requests.length ? 'None awaiting' : 'No requests'}</span>),
    },
    { key: 'nextAction', header: 'Next action', render: (student) => <span className={student.yours ? 'pending-work-next is-yours' : 'pending-work-next'}>{student.nextAction}</span> },
    { key: 'due', header: 'Due date', render: (student) => <DueDate student={student} /> },
    {
      key: 'actions', header: 'Actions',
      render: (student) => (
        <span className="pending-work-toggle">
          <Button variant="secondary" aria-expanded={open.has(student._id)} aria-controls={open.has(student._id) ? detailId(student) : undefined}
            aria-label={`Details for ${student.fullName}`} onClick={() => toggle(student._id)}>Details<MenuIcon name="chevron" /></Button>
        </span>
      ),
    },
  ];
  return (
    <>
      <Table label="Student workflows" className="pending-work-table-wrap" tableClassName="pending-work-table pending-work-student-table"
        columns={columns} rows={students.slice(0, limit)}
        renderDetail={(student) => open.has(student._id) && (
          <StudentDetail id={detailId(student)} student={student} reviewActions={reviewActions} onDecide={onDecide}
            exitExamRequestsById={exitExamRequestsById} graduationPlansById={graduationPlansById} />
        )} />
      {students.length > limit && <div className="pending-work-more"><Button variant="secondary" onClick={() => setLimit((value) => value + 20)}>
        Show more students ({students.length - limit} remaining)
      </Button></div>}
    </>
  );
}

export default function PendingWork() {
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const [state, setState] = useState({ data: null, loading: true, error: '' });
  const [revision, setRevision] = useState(0);
  const [manualRefresh, setManualRefresh] = useState(false);
  const [exitExamNotes, setExitExamNotes] = useState({});
  const [decidingExitExam, setDecidingExitExam] = useState('');
  const [graduationPlanNotes, setGraduationPlanNotes] = useState({});
  const [decidingGraduationPlan, setDecidingGraduationPlan] = useState('');
  const [decision, setDecision] = useState(null);
  const [decisionNote, setDecisionNote] = useState('');
  const [decisionError, setDecisionError] = useState('');
  const [deciding, setDeciding] = useState(false);
  const resultsHeading = useRef(null);
  const filtersSection = useRef(null);
  const chipFocus = useRef(null);
  const focusTasksOnChange = useRef(false);
  const value = (key) => params.get(key) || '';
  const groupBy = Object.hasOwn(groupOptions, value('group')) ? value('group') : 'studentType';
  const view = ['pending', 'completed', 'tasks'].includes(value('view')) ? value('view') : 'all';
  const change = (key, next) => {
    const updated = new URLSearchParams(params);
    if (next) updated.set(key, next); else updated.delete(key);
    setParams(updated, { replace: true });
  };
  const focusTasks = () => {
    resultsHeading.current?.focus({ preventScroll: true });
    resultsHeading.current?.scrollIntoView({ block: 'start' });
  };
  const selectView = (mode) => {
    if (mode !== 'tasks') { change('view', mode === 'all' ? '' : mode); return; }
    // This card displays a global total, so open its complete task list first.
    setParams({ view: 'tasks', group: 'requestType' }, { replace: true });
    if (view === 'tasks') focusTasks(); else focusTasksOnChange.current = true;
  };
  // After a chip is removed, focus the chip that took its place, else Clear filters.
  useEffect(() => {
    if (chipFocus.current === null) return;
    const chipButtons = filtersSection.current?.querySelectorAll('.filter-chip') || [];
    (chipButtons[Math.min(chipFocus.current, chipButtons.length - 1)]
      || filtersSection.current?.querySelector('.pending-work-filter-heading > .btn'))?.focus();
    chipFocus.current = null;
  }, [params]);
  useEffect(() => {
    if (view === 'tasks' && focusTasksOnChange.current) {
      focusTasksOnChange.current = false;
      focusTasks();
    }
  }, [view]);
  useEffect(() => {
    const controller = new AbortController();
    setState((current) => ({ ...current, loading: true, error: '' }));
    api.get('/pending-work', { signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setState({ data, loading: false, error: '' });
    }).catch((error) => {
      if (!controller.signal.aborted) setState((current) => ({ ...current, loading: false,
        error: getErrorMessage(error, 'Could not load pending work') }));
    });
    return () => controller.abort();
  }, [revision]);
  useEffect(() => {
    const refresh = () => { if (!document.hidden) setRevision((number) => number + 1); };
    const timer = setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, []);

  useEffect(() => { if (!state.loading) setManualRefresh(false); }, [state.loading]);
  const refreshing = manualRefresh && state.loading;
  const refresh = () => {
    if (refreshing) return;
    setManualRefresh(true);
    setRevision((number) => number + 1);
  };

  // Derived once per load; "now" is the moment the data arrived.
  const students = useMemo(() => {
    const now = Date.now();
    return (state.data?.students || []).map((student) => withUrgency(student, state.data?.term, now));
  }, [state.data]);
  const statuses = useMemo(() => [...new Set(students.map((student) => student.workflowStatus).filter(Boolean))].sort(), [students]);
  const sortBy = Object.hasOwn(sortOptions, value('sort')) ? value('sort') : 'priority';
  const byName = (a, b) => a.fullName.localeCompare(b.fullName);
  const byDue = (a, b) => (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity) || byName(a, b);
  const compare = sortBy === 'name' ? byName : sortBy === 'due' ? byDue
    : (a, b) => priorityRank[a.priority] - priorityRank[b.priority] || byDue(a, b);
  const exitExamRequests = state.data?.exitExamRequests || [];
  const graduationPlanRequests = state.data?.graduationPlanRequests || [];
  const exitExamRequestsById = new Map(exitExamRequests.map((request) => [String(request._id), request]));
  const graduationPlansById = new Map(graduationPlanRequests.map((request) => [String(request._id), request]));
  const requestTypes = state.data?.requestTypes || {};
  const advisors = useMemo(() => [...new Map(students.filter((s) => s.advisor)
    .map((s) => [s.advisor._id, s.advisor])).values()].sort((a, b) => a.fullName.localeCompare(b.fullName)), [state.data]);
  const search = value('search').trim().toLowerCase();
  const filtered = students.filter((student) => {
    if (search && ![
      student.fullName,
      student.studentId,
      student.email,
    ].some((text) => text?.toLowerCase().includes(search))) return false;
    if (value('type') && student.studentType !== value('type')) return false;
    if (value('advisor') && (student.advisor?._id || 'unassigned') !== value('advisor')) return false;
    if (value('request') && !student.requests.some((request) => request.type === value('request'))) return false;
    if (value('status') && student.workflowStatus !== value('status')) return false;
    if (value('priority') && student.priority !== value('priority')) return false;
    if (value('overdue') && !student.overdue) return false;
    if (view === 'tasks') return student.requests.some((request) => request.pending && (!value('request') || request.type === value('request')));
    return view === 'pending' ? student.needsAction : view === 'completed' ? student.complete && !student.needsAction : true;
  });
  const tasks = filtered.flatMap((student) => student.requests.flatMap((request, index) =>
    request.pending && (!value('request') || request.type === value('request'))
      ? [{ key: `${student._id}-${request.type}-${request.reference || index}`, student, request }] : []));
  const groups = new Map();
  for (const item of view === 'tasks' ? tasks : filtered) {
    const student = view === 'tasks' ? item.student : item;
    const keys = groupBy === 'advisor' ? [{ key: student.advisor?._id || 'unassigned', label: student.advisor?.fullName || 'Unassigned' }]
      : (groupBy === 'studentType' ? [student.studentType] : view === 'tasks' ? [item.request.label]
        : [...new Set(student.requests.length ? student.requests.filter((request) => !value('request') || request.type === value('request')).map((request) => request.label) : ['No requests'])])
        .map((label) => ({ key: label, label }));
    for (const { key, label } of keys) {
      if (!groups.has(key)) groups.set(key, { label, students: [] });
      groups.get(key).students.push(item);
    }
  }
  for (const group of groups.values()) {
    group.students.sort(view === 'tasks' ? (a, b) => compare(a.student, b.student) : compare);
  }
  const summary = state.data?.summary;
  const decideExitExamRequest = async (request, status) => {
    const responseNote = String(exitExamNotes[request._id] || '').trim();
    setDecidingExitExam(request._id);
    try {
      await withToast(toast, () => api.patch(`/graduation-plans/${encodeURIComponent(request.student._id)}`, {
        exitExamRequestDecision: { requestId: request._id, status, responseNote },
      }), {
        success: `Exit-exam request ${status.toLowerCase()}.`,
        error: `Could not ${status.toLowerCase()} the exit-exam request.`,
      });
      setRevision((number) => number + 1);
    } catch {
      // withToast reports the decision failure.
    } finally {
      setDecidingExitExam('');
    }
  };
  const decideGraduationPlan = async (request, status) => {
    const responseNote = String(graduationPlanNotes[request._id] || '').trim();
    setDecidingGraduationPlan(request._id);
    try {
      await withToast(toast, () => api.patch(`/graduation-plans/${encodeURIComponent(request.student._id)}`, {
        graduationPlanDecision: { status, responseNote },
      }), {
        success: status === 'Accepted'
          ? 'Graduation plan accepted.'
          : 'Graduation plan rejected and returned to the Advisor as a private draft.',
        error: `Could not ${status.toLowerCase()} the graduation plan.`,
      });
      setRevision((number) => number + 1);
    } catch {
      // withToast reports the decision failure.
    } finally {
      setDecidingGraduationPlan('');
    }
  };
  const openDecision = (next) => { setDecision(next); setDecisionNote(''); setDecisionError(''); };
  // Extra-hours decisions need a note for the Advisor and the student; the others take an optional one.
  const noteRequired = decision?.request.type === 'approval';
  const submitDecision = async () => {
    const note = decisionNote.trim();
    if (noteRequired && !note) { setDecisionError('Write a response note for the Advisor and the student'); return; }
    const { request, outcome } = decision;
    const reference = encodeURIComponent(request.reference);
    const send = request.type === 'slot_change'
      ? () => api.patch(`/schedules/slot-change-requests/${reference}/decision`,
        { decision: outcome, responseNote: note, ...(outcome === 'Approved' ? { replacementSlotId: request.requestedSlot } : {}) })
      : request.type === 'removal'
        ? () => api.patch(`/mandatory-course-removal-requests/${reference}`, { status: outcome, responseNote: note })
        : () => api.post(`/extra-hours-requests/${reference}/decision`, { decision: outcome, note });
    setDeciding(true);
    try {
      await withToast(toast, send, {
        success: `${request.label} ${outcome.toLowerCase()} for ${decision.student.fullName}.`,
        error: `Could not ${outcome === 'Approved' ? 'approve' : 'reject'} the request.`,
      });
      setDecision(null);
      setRevision((number) => number + 1);
    } catch {
      // withToast reports the failure; the dialog stays open so the note is not lost.
    } finally {
      setDeciding(false);
    }
  };
  const chips = [
    value('search') && { key: 'search', label: `Search: ${value('search')}` },
    value('type') && { key: 'type', label: `Student type: ${value('type')}` },
    value('request') && { key: 'request', label: `Request type: ${requestTypes[value('request')] || value('request')}` },
    value('advisor') && { key: 'advisor', label: `Advisor: ${value('advisor') === 'unassigned' ? 'Unassigned'
      : advisors.find((advisor) => advisor._id === value('advisor'))?.fullName || 'Selected Advisor'}` },
    value('status') && { key: 'status', label: `Workflow status: ${value('status')}` },
    value('priority') && { key: 'priority', label: `Priority: ${priorityOptions[value('priority')] || value('priority')}` },
    value('overdue') && { key: 'overdue', label: 'Overdue only' },
  ].filter(Boolean);
  const reviewActions = {
    exitExamNotes,
    setExitExamNotes,
    decidingExitExam,
    decideExitExamRequest,
    graduationPlanNotes,
    setGraduationPlanNotes,
    decidingGraduationPlan,
    decideGraduationPlan,
    termHeading: view === 'tasks' ? 'h4' : 'h3',
  };
  const GroupHeading = view === 'tasks' ? 'h3' : 'h2';
  const stats = [
    { label: 'All students', count: summary?.students, mode: 'all', detail: 'Normal and advising students', icon: 'students' },
    { label: 'Need follow-up', count: summary?.needsAction, mode: 'pending', detail: 'Students with an outstanding step', icon: 'alert', tone: 'warning' },
    { label: 'Awaiting action', count: summary?.pendingRequests, mode: 'tasks', detail: 'Open requests and next actions', icon: 'clock', tone: 'primary' },
    { label: 'Completed', count: summary?.completed, mode: 'completed', detail: 'Students with no outstanding steps', icon: 'check', tone: 'success' },
  ];
  return (
    <div className="pending-work-page">
      <PageHeader title="Pending work" subtitle="Each student's workflow status, blocking step and open requests"
        actions={<Button loading={refreshing} variant="secondary" aria-disabled={refreshing || undefined} onClick={refresh}>{refreshing ? 'Refreshing…' : 'Refresh dashboard'}</Button>} />
      <StatGrid label="Workflow overview" selected={view} onSelect={selectView} controls="pending-work-results"
        items={stats.map((stat) => ({ key: stat.mode, label: stat.label, value: stat.count, detail: stat.detail, icon: stat.icon, tone: stat.tone }))} />
      <section ref={filtersSection} className="pending-work-filters" aria-label="Filter pending work">
        <div className="pending-work-filter-heading"><h2>Find the work that needs you</h2>
        <ExpandableSearch label="Search students" name="work-search" placeholder="Student name, ID or GUC email" value={value('search')}
          onChange={(event) => change('search', event.target.value)} onClear={() => change('search', '')} />
        <FilterPanel activeCount={['type', 'request', 'advisor', 'status', 'priority', 'overdue'].filter((key) => value(key)).length}>
        <div className="pending-work-filter-grid">
          <Field label="Student type" name="work-type" as="select" value={value('type')} onChange={(event) => change('type', event.target.value)}>
            <option value="">All student types</option><option>Normal Student</option><option>Advising Student</option></Field>
          <Field label="Request type" name="work-request" as="select" value={value('request')} onChange={(event) => change('request', event.target.value)}>
            <option value="">All request types</option>{Object.entries(requestTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</Field>
          <Field label="Advisor" name="work-advisor" as="select" value={value('advisor')} onChange={(event) => change('advisor', event.target.value)}>
            <option value="">All Advisors</option><option value="unassigned">Unassigned</option>{advisors.map((advisor) => <option key={advisor._id} value={advisor._id}>{advisor.fullName}</option>)}</Field>
          <Field label="Workflow status" name="work-status" as="select" value={value('status')} onChange={(event) => change('status', event.target.value)}>
            <option value="">All workflow statuses</option>{statuses.map((status) => <option key={status}>{status}</option>)}</Field>
          <Field label="Priority" name="work-priority" as="select" value={value('priority')} onChange={(event) => change('priority', event.target.value)}>
            <option value="">All priorities</option>{Object.entries(priorityOptions).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</Field>
          <Field label="Overdue only" name="work-overdue" type="checkbox" checked={Boolean(value('overdue'))}
            onChange={(event) => change('overdue', event.target.checked ? '1' : '')} />
        </div>
        </FilterPanel>
        <Button variant="danger" onClick={() => setParams({}, { replace: true })}>Clear filters</Button></div>
        {chips.length > 0 && (
          <ul className="filter-chips" aria-label="Active filters">{chips.map((chip, index) => (
            <li key={chip.key}>
              <button type="button" className="filter-chip" aria-label={`Remove filter ${chip.label}`} onClick={() => { chipFocus.current = index; change(chip.key, ''); }}>
                {chip.label}<MenuIcon name="close" />
              </button>
            </li>
          ))}</ul>
        )}
      </section>
      <div id="pending-work-results">
      {view === 'tasks' && <div className="pending-work-task-heading">
        <h2 ref={resultsHeading} tabIndex={-1}>Tasks awaiting action</h2>
        <p className="text-muted">One row per pending task. A student can have more than one task.</p>
      </div>}
      <div className="pending-work-toolbar">
        <div>
          <p role="status" aria-atomic="true">{state.loading && !state.data ? 'Loading student workflows…' : view === 'tasks'
            ? `${tasks.length} of ${summary?.pendingRequests || 0} pending tasks · ${countLabel(filtered.length, 'student')}`
            : `${filtered.length} of ${students.length} students`}</p>
          {state.data && <p className="text-muted text-small pending-work-meta">Updated {new Date(state.data.generatedAt).toLocaleTimeString()} · Refreshes every minute</p>}
        </div>
        <div className="pending-work-view-controls">
          <Field label="Sort by" name="work-sort" as="select" value={sortBy} onChange={(event) => change('sort', event.target.value === 'priority' ? '' : event.target.value)}>
            {Object.entries(sortOptions).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</Field>
          <Field label="Group by" name="work-group" as="select" value={groupBy} onChange={(event) => change('group', event.target.value)}>
            {Object.entries(groupOptions).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</Field>
        </div>
      </div>
      {state.error && <Alert kind="error">{state.error}{state.data && ' Showing the last successful snapshot.'}</Alert>}
      {!state.loading && !state.error && !filtered.length && <EmptyState>{view === 'tasks'
        ? (summary?.pendingRequests ? 'No pending tasks match these filters. Use Awaiting action to see all pending tasks.' : 'No tasks are awaiting action. You’re all caught up.')
        : students.length ? 'No students match these filters. Reset filters to see every student.' : 'No student accounts have been added yet.'}</EmptyState>}
      {view !== 'tasks' && groupBy === 'requestType' && filtered.length > 0 && <p className="text-muted text-small">Students with multiple request types appear in each relevant group. The student count counts each student once.</p>}
      {[...groups.entries()].sort(([, a], [, b]) => a.label.localeCompare(b.label)).map(([key, { label: name, students: rows }]) => (
        <section key={`${view === 'tasks' ? 'tasks' : 'students'}-${groupBy}-${key}`} className="pending-work-group" aria-label={`${name} ${view === 'tasks' ? 'tasks' : 'workflows'}`}>
          <div className="pending-work-group-heading"><GroupHeading>{name}</GroupHeading><span className="text-muted text-small">{rows.length} {view === 'tasks' ? `task${rows.length === 1 ? '' : 's'}` : `student${rows.length === 1 ? '' : 's'}`}</span>
            <span className="text-muted text-small">{view === 'tasks'
              ? countLabel(new Set(rows.map((row) => row.student._id)).size, 'student')
              : `${rows.filter((row) => row.needsAction).length} need follow-up`}</span></div>
          {view === 'tasks'
            ? <TaskRows
              tasks={rows}
              showType={groupBy !== 'studentType'}
              showLabel={groupBy !== 'requestType'}
              reviewActions={reviewActions}
              exitExamRequestsById={exitExamRequestsById}
              graduationPlansById={graduationPlansById}
            />
            : <StudentRows
              students={rows}
              onDecide={openDecision}
              reviewActions={reviewActions}
              exitExamRequestsById={exitExamRequestsById}
              graduationPlansById={graduationPlansById}
            />}
        </section>
      ))}
      </div>
      <p className="pending-work-note text-muted text-small"><MenuIcon name="history" />Statuses and blocking steps come from recorded actions. Advisors cannot edit them here.</p>
      <ConfirmDialog
        open={Boolean(decision)}
        busy={deciding}
        title={decision ? `${decision.outcome === 'Approved' ? 'Approve' : 'Reject'} this ${decision.request.label.toLowerCase()} request?` : ''}
        message={decision ? `${decision.student.fullName} · ${decision.request.description}. The decision is final once saved.` : ''}
        confirmLabel={decision?.outcome === 'Approved' ? 'Approve' : 'Reject'}
        busyLabel="Saving decision…"
        confirmVariant={decision?.outcome === 'Approved' ? 'primary' : 'danger'}
        onConfirm={submitDecision}
        onCancel={() => { if (!deciding) setDecision(null); }}
      >
        <Field as="textarea" label={noteRequired ? 'Response note' : 'Response note (optional)'} name="decision-note" value={decisionNote}
          maxLength={1000} required={noteRequired} error={decisionError}
          hint={noteRequired ? 'The Advisor and the student see this note.' : undefined}
          onChange={(event) => { setDecisionNote(event.target.value); setDecisionError(''); }} />
      </ConfirmDialog>
    </div>
  );
}
