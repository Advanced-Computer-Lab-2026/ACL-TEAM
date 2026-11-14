import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import api, { getErrorMessage } from '../../../api';
import { Alert, Badge, Button, Card, EmptyState, Field, MenuIcon, PageHeader, StudentTypeBadge } from '../../../ui';
import { useToast, withToast } from '../../../feedback/ToastContext';

const base = '/coordinator';
const groupOptions = { studentType: 'Student type', requestType: 'Request type', advisor: 'Advisor' };
const countLabel = (count, label) => `${count} ${label}${count === 1 ? '' : 's'}`;

function StudentIdentity({ student }) {
  return (
    <>
      <Link className="pending-work-name" to={`${base}/students/${student._id}`}>{student.fullName}</Link>
      <span className="text-muted text-small pending-work-meta">{student.studentId || student.email}</span>
      <StudentTypeBadge type={student.studentType} />
      {(student.isActive === false || student.enrollmentStatus === 'inactive') && <span className="pending-work-meta text-muted text-small">Inactive account / enrollment</span>}
    </>
  );
}

function TaskRows({ tasks }) {
  const [limit, setLimit] = useState(20);
  return (
    <>
      <div className="pending-work-table-wrap">
        <table className="table pending-work-table pending-work-task-table" aria-label="Pending tasks">
          <thead><tr><th scope="col">Student</th><th scope="col">Pending task</th><th scope="col">Blocking step</th>
            <th scope="col">Advisor</th><th scope="col">Follow up</th></tr></thead>
          <tbody>{tasks.slice(0, limit).map(({ key, student, request }) => (
            <tr key={key}>
              <td><StudentIdentity student={student} /></td>
              <td><strong>{request.label}</strong><span className="pending-work-meta"><Badge tone="warning">{request.status}</Badge></span>
                <p className="text-small pending-work-task-description">{request.description}</p></td>
              <td>{student.blockingStep || request.description || 'Review this request'}</td>
              <td>{student.advisor?.fullName || <Link to={`${base}/advisors`}>Unassigned</Link>}</td>
              <td>{request.type === 'removal' && request.reference
                ? <Link to={`${base}/mandatory-course-removal-requests/${request.reference}`}>Open request</Link>
                : <Link to={`${base}/students/${student._id}`}>View student</Link>}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {tasks.length > limit && <div className="pending-work-more"><Button variant="secondary" onClick={() => setLimit((number) => number + 20)}>
        Show more tasks ({tasks.length - limit} remaining)
      </Button></div>}
    </>
  );
}

function StudentRows({ students }) {
  const [limit, setLimit] = useState(20);
  return (
    <>
      <div className="pending-work-table-wrap">
        <table className="table pending-work-table" aria-label="Student workflows">
          <thead><tr><th scope="col">Student</th><th scope="col">Workflow status</th><th scope="col">Blocking step</th>
            <th scope="col">Requests & next actions</th><th scope="col">Advisor</th></tr></thead>
          <tbody>{students.slice(0, limit).map((student) => (
            <tr key={student._id}>
              <td><StudentIdentity student={student} /></td>
              <td><Badge tone={student.complete && !student.needsAction ? 'success' : student.needsAction ? 'warning' : 'info'}>{student.workflowStatus}</Badge></td>
              <td>{student.blockingStep || <span className="text-muted">No blocking step</span>}</td>
              <td>{!student.requests.length ? <span className="text-muted">No requests</span> : (
                <details className="pending-work-requests">
                  <summary>{student.pendingCount ? `${student.pendingCount} awaiting action` : 'No requests awaiting action'}
                    <span className="text-muted text-small">{student.requests.length} recorded item{student.requests.length === 1 ? '' : 's'}</span></summary>
                  <ul>{student.requests.map((request, index) => (
                    <li key={`${request.type}-${request.reference || index}`}>
                      <strong>{request.label}</strong> <Badge tone={request.pending ? 'warning' : 'neutral'}>{request.status}</Badge>
                      <p className="text-small">{request.description}</p>
                      {request.type === 'removal' && request.reference && <Link to={`${base}/mandatory-course-removal-requests/${request.reference}`}>Open request</Link>}
                    </li>
                  ))}</ul>
                </details>
              )}</td>
              <td>{student.advisor?.fullName || <Link to={`${base}/advisors`}>Unassigned</Link>}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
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
  const [exitExamNotes, setExitExamNotes] = useState({});
  const [decidingExitExam, setDecidingExitExam] = useState('');
  const [graduationPlanNotes, setGraduationPlanNotes] = useState({});
  const [decidingGraduationPlan, setDecidingGraduationPlan] = useState('');
  const [graduationPlanSearch, setGraduationPlanSearch] = useState('');
  const resultsHeading = useRef(null);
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

  const students = state.data?.students || [];
  const exitExamRequests = state.data?.exitExamRequests || [];
  const graduationPlanRequests = state.data?.graduationPlanRequests || [];
  const normalizedGraduationPlanSearch = graduationPlanSearch.trim().toLowerCase();
  const filteredGraduationPlanRequests = graduationPlanRequests.filter((request) => (
    [
      request.student?.studentId,
      request.student?.email,
      request.advisor?.fullName,
      request.advisor?.email,
    ].some((value) => String(value || '').toLowerCase().includes(normalizedGraduationPlanSearch))
  ));
  const requestTypes = state.data?.requestTypes || {};
  const advisors = useMemo(() => [...new Map(students.filter((s) => s.advisor)
    .map((s) => [s.advisor._id, s.advisor])).values()].sort((a, b) => a.fullName.localeCompare(b.fullName)), [state.data]);
  const search = value('search').trim().toLowerCase();
  const filtered = students.filter((student) => {
    if (search && ![student.fullName, student.studentId, student.email].some((text) => text?.toLowerCase().includes(search))) return false;
    if (value('type') && student.studentType !== value('type')) return false;
    if (value('advisor') && (student.advisor?._id || 'unassigned') !== value('advisor')) return false;
    if (value('request') && !student.requests.some((request) => request.type === value('request'))) return false;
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
  const stats = [
    { label: 'All students', count: summary?.students, icon: 'students', mode: 'all', detail: 'Normal and advising students' },
    { label: 'Need follow-up', count: summary?.needsAction, icon: 'history', mode: 'pending', detail: 'Students with an outstanding step' },
    { label: 'Awaiting action', count: summary?.pendingRequests, icon: 'notifications', mode: 'tasks', detail: 'Open requests and next actions' },
    { label: 'Completed', count: summary?.completed, icon: 'schedule', mode: 'completed', detail: 'Students with no outstanding steps' },
  ];
  return (
    <div className="pending-work-page">
      <PageHeader title="Pending work" subtitle="Every student, every next step. Follow the workflow from request to completion."
        meta={<Badge tone="info">System-derived statuses</Badge>}
        actions={<Button variant="secondary" disabled={state.loading} onClick={() => setRevision((number) => number + 1)}>{state.loading ? 'Refreshing…' : 'Refresh dashboard'}</Button>} />
      {exitExamRequests.length > 0 && (
        <Card title={`Exit-exam requests (${exitExamRequests.length})`}>
          {exitExamRequests.map((request) => (
            <section key={request._id} className="mt-3">
              <h3>
                {request.student?.fullName || 'Student'} ({request.student?.studentId || 'ID unavailable'}) — {request.courseCode}
                {' '}
                <Badge tone={request.status === 'Pending' ? 'warning' : request.status === 'Approved' ? 'success' : 'danger'}>
                  {request.status}
                </Badge>
              </h3>
              <p>{request.reason}</p>
              <p className="text-muted text-small">Advisor: {request.advisor?.fullName || 'Unknown'}</p>
              {request.status === 'Pending' ? (
                <>
                  <Field
                    as="textarea"
                    label={`Response note for ${request.courseCode}`}
                    name={`exit-exam-response-${request._id}`}
                    value={exitExamNotes[request._id] || ''}
                    required
                    minLength={3}
                    maxLength={1000}
                    onChange={(event) => setExitExamNotes((current) => ({
                      ...current,
                      [request._id]: event.target.value,
                    }))}
                    hint="A response note is required for either decision."
                  />
                  <div className="toolbar">
                    <Button
                      onClick={() => decideExitExamRequest(request, 'Approved')}
                      disabled={decidingExitExam === request._id
                        || String(exitExamNotes[request._id] || '').trim().length < 3}
                    >
                      {decidingExitExam === request._id ? 'Saving decision…' : 'Approve request'}
                    </Button>
                    <Button
                      variant="danger"
                      onClick={() => decideExitExamRequest(request, 'Rejected')}
                      disabled={decidingExitExam === request._id
                        || String(exitExamNotes[request._id] || '').trim().length < 3}
                    >
                      Reject request
                    </Button>
                  </div>
                </>
              ) : (
                <p className="text-muted mb-0">Coordinator response: {request.responseNote}</p>
              )}
            </section>
          ))}
        </Card>
      )}
      {graduationPlanRequests.length > 0 && (
        <Card title={`Graduation plan requests (${graduationPlanRequests.length})`}>
          <Field
            label="Search submitted plans"
            name="graduation-plan-search"
            type="search"
            placeholder="Student ID, Advisor name or GUC email"
            value={graduationPlanSearch}
            onChange={(event) => setGraduationPlanSearch(event.target.value)}
          />
          {!filteredGraduationPlanRequests.length ? (
            <EmptyState>No submitted graduation plans match this search.</EmptyState>
          ) : filteredGraduationPlanRequests.map((request) => (
            <section key={request._id} className="mt-3">
              <h3>
                {request.student?.fullName || 'Student'} ({request.student?.studentId || 'ID unavailable'})
                {' '}
                <Badge tone="warning">Submitted</Badge>
              </h3>
              <p className="text-muted text-small">
                Advisor: {request.advisor?.fullName || 'Unknown'}
                {request.submittedAt && ` · Submitted ${new Date(request.submittedAt).toLocaleString()}`}
              </p>
              <p>{request.remainingCourseCount} remaining courses · {request.totalCreditHours} planned credit hours</p>
              <details>
                <summary>Review planned terms</summary>
                {request.terms?.map((term) => (
                  <section key={`${request._id}-${term.academicYear}-${term.name}`} className="mt-3">
                    <h4>{term.name} {term.academicYear}</h4>
                    <ul>
                      {(term.courses || []).map((course) => (
                        <li key={course.code}>{course.code} — {course.name} ({course.creditHours} credits)</li>
                      ))}
                    </ul>
                  </section>
                ))}
              </details>
              <Field
                as="textarea"
                label={`Response note for ${request.student?.fullName || 'this student'}'s graduation plan`}
                name={`graduation-plan-response-${request._id}`}
                value={graduationPlanNotes[request._id] || ''}
                required
                minLength={3}
                maxLength={1000}
                onChange={(event) => setGraduationPlanNotes((current) => ({
                  ...current,
                  [request._id]: event.target.value,
                }))}
                hint="Acceptance confirms that the remaining requirements can be completed within one year. A note is required for either decision."
              />
              <div className="toolbar">
                <Button
                  onClick={() => decideGraduationPlan(request, 'Accepted')}
                  disabled={decidingGraduationPlan === request._id
                    || String(graduationPlanNotes[request._id] || '').trim().length < 3}
                >
                  {decidingGraduationPlan === request._id ? 'Saving decision…' : 'Accept plan'}
                </Button>
                <Button
                  variant="danger"
                  onClick={() => decideGraduationPlan(request, 'Rejected')}
                  disabled={decidingGraduationPlan === request._id
                    || String(graduationPlanNotes[request._id] || '').trim().length < 3}
                >
                  Reject plan
                </Button>
              </div>
            </section>
          ))}
        </Card>
      )}
      <div className="pending-work-stats" aria-label="Workflow overview">
        {stats.map((stat) => (
          <button key={stat.label} type="button" className={`pending-work-stat${view === stat.mode ? ' is-selected' : ''}`}
            aria-pressed={view === stat.mode} aria-controls="pending-work-results" onClick={() => selectView(stat.mode)}>
            <span className="pending-work-stat-top">{stat.label}<MenuIcon name={stat.icon} /></span>
            <strong>{stat.count ?? '—'}</strong><span className="text-muted text-small">{stat.detail}</span>
          </button>
        ))}
      </div>
      <section className="card pending-work-filters" aria-label="Filter pending work">
        <div className="pending-work-filter-heading"><h2>Find the work that needs you</h2>
          <Button variant="secondary" onClick={() => setParams({}, { replace: true })}>Reset filters</Button></div>
        <div className="pending-work-filter-grid">
          <Field label="Search students" name="work-search" type="search" placeholder="Name, student ID or email" value={value('search')} onChange={(event) => change('search', event.target.value)} />
          <Field label="Student type" name="work-type" as="select" value={value('type')} onChange={(event) => change('type', event.target.value)}>
            <option value="">All student types</option><option>Normal Student</option><option>Advising Student</option></Field>
          <Field label="Request type" name="work-request" as="select" value={value('request')} onChange={(event) => change('request', event.target.value)}>
            <option value="">All request types</option>{Object.entries(requestTypes).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</Field>
          <Field label="Advisor" name="work-advisor" as="select" value={value('advisor')} onChange={(event) => change('advisor', event.target.value)}>
            <option value="">All Advisors</option><option value="unassigned">Unassigned</option>{advisors.map((advisor) => <option key={advisor._id} value={advisor._id}>{advisor.fullName}</option>)}</Field>
        </div>
      </section>
      <div id="pending-work-results">
      {view === 'tasks' && <div className="pending-work-task-heading">
        <h2 ref={resultsHeading} tabIndex={-1}>Tasks awaiting action</h2>
        <p className="text-muted">One row per pending task. A student can have more than one task.</p>
      </div>}
      <div className="pending-work-toolbar">
        <p role="status" aria-atomic="true">{state.loading && !state.data ? 'Loading student workflows…' : view === 'tasks'
          ? `${tasks.length} of ${summary?.pendingRequests || 0} pending tasks · ${countLabel(filtered.length, 'student')}`
          : `${filtered.length} of ${students.length} students`}
          {state.data && <span className="text-muted text-small pending-work-meta">Updated {new Date(state.data.generatedAt).toLocaleTimeString()} · Refreshes every minute</span>}</p>
        <Field label="Group by" name="work-group" as="select" value={groupBy} onChange={(event) => change('group', event.target.value)}>
          {Object.entries(groupOptions).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</Field>
      </div>
      {state.error && <Alert kind="error">{state.error}{state.data && ' Showing the last successful snapshot.'}</Alert>}
      {!state.loading && !state.error && !filtered.length && <EmptyState>{view === 'tasks'
        ? (summary?.pendingRequests ? 'No pending tasks match these filters. Use Awaiting action to see all pending tasks.' : 'No tasks are awaiting action. You’re all caught up.')
        : students.length ? 'No students match these filters. Reset filters to see every student.' : 'No student accounts have been added yet.'}</EmptyState>}
      {view !== 'tasks' && groupBy === 'requestType' && filtered.length > 0 && <p className="text-muted text-small">Students with multiple request types appear in each relevant group. The student count counts each student once.</p>}
      {[...groups.entries()].sort(([, a], [, b]) => a.label.localeCompare(b.label)).map(([key, { label: name, students: rows }]) => (
        <section key={`${view === 'tasks' ? 'tasks' : 'students'}-${groupBy}-${key}`} className="pending-work-group" aria-label={`${name} ${view === 'tasks' ? 'tasks' : 'workflows'}`}>
          <div className="pending-work-group-heading"><h2>{name}</h2><Badge>{rows.length} {view === 'tasks' ? `task${rows.length === 1 ? '' : 's'}` : `student${rows.length === 1 ? '' : 's'}`}</Badge>
            <span className="text-muted text-small">{view === 'tasks'
              ? countLabel(new Set(rows.map((row) => row.student._id)).size, 'student')
              : `${rows.filter((row) => row.needsAction).length} need follow-up`}</span></div>
          {view === 'tasks' ? <TaskRows tasks={rows} /> : <StudentRows students={rows} />}
        </section>
      ))}
      </div>
      <p className="pending-work-note text-muted text-small"><MenuIcon name="history" />Statuses and blocking steps come from recorded actions. Advisors cannot edit them here.</p>
    </div>
  );
}
