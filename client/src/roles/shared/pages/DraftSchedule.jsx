import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader, Card, Table, Badge, Alert, Button, Field, ReopenScheduleDialog, formatDateTime, PageLoader } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { useToast } from '../../../feedback/ToastContext';
import { useAuth } from '../../../context/AuthContext';
import { ROLE_PATHS } from '../../roleConfig';
import DraftSchedulePreview from '../components/DraftSchedulePreview';
import TimetableSuggestions from '../components/TimetableSuggestions';
import { TYPE_LABELS, describePreference } from '../preferenceFormat';

// Advisor, Coordinator - build an advising student's draft schedule.
// Req 63: select the mandatory courses first; they use up the credit-hour allowance.
// Req 70: view the other courses the student is eligible to take in the term.
// Req 71: add an eligible non-mandatory course to the draft.
// Req 72: remove a non-mandatory course from the draft.
// Req 73: see the selected, allowed, extra and remaining credit hours while building.
// Req 74: save an incomplete schedule as a draft and continue it later.
// Route: <role>/students/:studentId/draft-schedule  (the student's database id)

const outcomeTone = (status) => (status === 'failed' ? 'warning' : 'danger');
const sentence = (value) => (value ? value.charAt(0).toUpperCase() + value.slice(1) : '—');
// Statuses from which the schedule can be sent for student review.
const SENDABLE = ['Draft', 'Reopened', 'Pending Approval'];

// Req 73 - the credit-hour budget: mandatory and chosen hours against the allowance plus approved extra hours.
function CreditBudget({ hours }) {
  if (hours.limit == null) {
    return <p className="m-0"><strong>{hours.selected}</strong> credit hours selected. No allowance is set for this student.</p>;
  }
  const chosen = hours.selected - hours.mandatoryHours;
  const scale = Math.max(hours.limit, hours.selected) || 1;
  const share = (n) => ({ '--share': `${(n / scale) * 100}%` });
  return (
    <div className="credit-budget">
      <p className="credit-budget-total"><strong>{hours.selected}</strong> of {hours.limit} credit hours</p>
      <span className="credit-budget-bar" aria-hidden="true">
        {hours.mandatoryHours > 0 && <span className="is-mandatory" style={share(hours.mandatoryHours)} />}
        {chosen > 0 && <span className="is-chosen" style={share(chosen)} />}
      </span>
      <ul className="credit-budget-legend">
        <li><span className="credit-key is-mandatory" />Mandatory<strong>{hours.mandatoryHours}</strong></li>
        <li><span className="credit-key is-chosen" />Chosen<strong>{chosen}</strong></li>
        <li><span className="credit-key" />{hours.remaining < 0 ? 'Over by' : 'Remaining'}<strong>{Math.abs(hours.remaining)}</strong></li>
      </ul>
      {hours.approvedExtraHours > 0 && (
        <p className="text-muted text-small m-0">
          Allowance {hours.allowance} plus {hours.approvedExtraHours} approved extra hours, {hours.extraHoursUsed} of them used.
        </p>
      )}
    </div>
  );
}

export default function DraftSchedule() {
  const { studentId } = useParams();
  const { user } = useAuth();
  const base = ROLE_PATHS[user.role];
  const toast = useToast();

  const [data, setData] = useState(null);
  const [termId, setTermId] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState([]);
  const [saving, setSaving] = useState(false);
  const [adding, setAdding] = useState('');
  const [removing, setRemoving] = useState('');
  const [note, setNote] = useState('');
  const [reviewBusy, setReviewBusy] = useState(false);
  const [slotsDirty, setSlotsDirty] = useState(false);
  // Bumped when a suggested timetable is saved, so the group pickers below restart from the saved groups.
  const [suggestionVersion, setSuggestionVersion] = useState(0);
  const [reopenOpen, setReopenOpen] = useState(false);
  const [reopeningReason, setReopeningReason] = useState('');
  const [reopenError, setReopenError] = useState('');
  const noteEdited = useRef(false);
  // Req 58 - the student's scheduling preferences stay in view while the draft is built.
  const [preferences, setPreferences] = useState(undefined);
  const [preferencesError, setPreferencesError] = useState('');

  useEffect(() => {
    let active = true;
    api.get(`/preferences/student/${encodeURIComponent(studentId)}`)
      .then(({ data: body }) => { if (active) setPreferences(body.preferences || null); })
      .catch((err) => { if (active) setPreferencesError(getErrorMessage(err, 'Could not load the scheduling preferences')); });
    return () => { active = false; };
  }, [studentId]);

  const apply = useCallback((result) => {
    setData(result);
    setSelected(result.mandatoryCourses.filter((course) => course.selected).map((course) => course.code));
    // Keep a note that is being typed; otherwise show the one saved with the draft.
    if (!noteEdited.current) setNote(result.draft?.note || '');
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    api.get(`/students/${encodeURIComponent(studentId)}/draft-schedule`, { params: termId ? { termId } : undefined })
      .then(({ data: result }) => { if (active) apply(result); })
      .catch((err) => { if (active) setError(getErrorMessage(err, 'Could not load the draft schedule')); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [studentId, termId, apply]);

  // Req 62 - open the draft here when none exists yet, then reload the builder.
  const openDraft = async () => {
    setSaving(true);
    try {
      const { data: opened } = await api.post(`/students/${encodeURIComponent(studentId)}/open-draft-schedule`);
      const { data: result } = await api.get(`/students/${encodeURIComponent(studentId)}/draft-schedule`, { params: termId ? { termId } : undefined });
      apply(result);
      toast.success(opened.message);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not open the draft schedule'));
    } finally {
      setSaving(false);
    }
  };

  const toggle = (code) => setSelected((list) => (list.includes(code) ? list.filter((c) => c !== code) : [...list, code]));

  const saveMandatory = async () => {
    setSaving(true);
    try {
      const { data: result } = await api.put(`/students/${encodeURIComponent(studentId)}/draft-schedule/mandatory-courses`, {
        courseCodes: selected, termId: data.term?.id,
      });
      apply(result);
      toast.success(result.message);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not save the mandatory courses'));
    } finally {
      setSaving(false);
    }
  };

  const addCourse = async (code) => {
    setAdding(code);
    try {
      const { data: result } = await api.post(`/students/${encodeURIComponent(studentId)}/draft-schedule/courses`, { courseCode: code });
      apply(result);
      toast.success(result.message);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not add the course'));
    } finally {
      setAdding('');
    }
  };

  const removeCourse = async (code) => {
    setRemoving(code);
    try {
      const { data: result } = await api.delete(`/students/${encodeURIComponent(studentId)}/draft-schedule/courses/${encodeURIComponent(code)}`);
      apply(result);
      toast.success(result.message);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not remove the course'));
    } finally {
      setRemoving('');
    }
  };

  const saveDraft = async () => {
    setSaving(true);
    try {
      const { data: result } = await api.put(`/students/${encodeURIComponent(studentId)}/draft-schedule/save`, { note });
      noteEdited.current = false;
      apply(result);
      toast.success(result.message);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not save the draft'));
    } finally {
      setSaving(false);
    }
  };

  const draft = data?.draft;
  const saveSlots = async (assignments) => {
    setSaving(true); setError('');
    try {
      const { data: result } = await api.put(`/students/${encodeURIComponent(studentId)}/draft-schedule/slots`, { assignments });
      apply(result); toast.success(result.message); return true;
    } catch (err) { setError(getErrorMessage(err, 'Could not save slot assignments')); return false; }
    finally { setSaving(false); }
  };
  const applySuggestion = async (assignments) => {
    const saved = await saveSlots(assignments);
    if (saved) setSuggestionVersion((version) => version + 1);
    return saved;
  };
  const reviewAction = async (send = false) => {
    setReviewBusy(true);
    setError('');
    try {
      const url = `/students/${encodeURIComponent(studentId)}/draft-schedule`;
      const { data: result } = send ? await api.post(`${url}/ready`) : await api.get(url);
      apply(result);
      if (send) toast.success(result.message);
    } catch (err) {
      if (err.response?.data?.validation) setData((previous) => ({ ...previous, validation: err.response.data.validation }));
      setError(getErrorMessage(err, 'Could not validate the schedule'));
    } finally { setReviewBusy(false); }
  };
  const editable = Boolean(draft?.editable);
  const processSchedule = async () => {
    setReviewBusy(true); setError('');
    try {
      const { data: result } = await api.post(`/students/${encodeURIComponent(studentId)}/schedule-lifecycle`, { action: 'processed' });
      toast.success(result.message);
      apply((await api.get(`/students/${encodeURIComponent(studentId)}/draft-schedule`)).data);
    } catch (err) {
      if (err.response?.data?.processing) setData((previous) => ({ ...previous, processing: err.response.data.processing }));
      setError(getErrorMessage(err, 'Could not process the schedule'));
    } finally { setReviewBusy(false); }
  };
  const hours = data?.hours;
  const reopenSchedule = async () => {
    setReviewBusy(true); setReopenError('');
    try {
      const { data: result } = await api.post(`/students/${encodeURIComponent(studentId)}/schedule-lifecycle`, { action: 'reopened', reason: reopeningReason.trim() });
      setReopenOpen(false); setReopeningReason('');
      toast.success(result.message);
      apply((await api.get(`/students/${encodeURIComponent(studentId)}/draft-schedule`)).data);
    } catch (err) { setReopenError(getErrorMessage(err, 'Could not reopen the schedule')); }
    finally { setReviewBusy(false); }
  };
  const selectedHours = data
    ? data.mandatoryCourses.filter((course) => selected.includes(course.code)).reduce((sum, c) => sum + c.creditHours, 0)
    : 0;
  const mandatoryChanged = data
    && (selected.length !== data.mandatoryCourses.filter((c) => c.selected).length
      || data.mandatoryCourses.some((c) => c.selected !== selected.includes(c.code)));

  const mandatoryColumns = [
    {
      key: 'select',
      header: 'Include',
      render: (course) => (
        <input type="checkbox" aria-label={`Include ${course.code}`} checked={selected.includes(course.code)}
               disabled={!editable || !course.offeredInTerm} onChange={() => toggle(course.code)} />
      ),
    },
    { key: 'code', header: 'Course code' },
    { key: 'name', header: 'Course name' },
    { key: 'status', header: 'Outcome', render: (course) => <Badge tone={outcomeTone(course.status)}>{sentence(course.status)}</Badge> },
    { key: 'grade', header: 'Grade', render: (course) => course.grade || '—' },
    { key: 'creditHours', header: 'Credit hours', align: 'end' },
    {
      key: 'offeredInTerm',
      header: 'Offered this term',
      render: (course) => (course.offeredInTerm ? 'Yes' : <Badge tone="warning">Not offered</Badge>),
    },
  ];

  const eligibleColumns = [
    { key: 'code', header: 'Course code' },
    { key: 'name', header: 'Course name' },
    { key: 'category', header: 'Type', render: (course) => sentence(course.category) },
    { key: 'recommendedSemester', header: 'Semester', render: (course) => course.recommendedSemester || '—' },
    { key: 'creditHours', header: 'Credit hours', align: 'end' },
    {
      key: 'action',
      header: '',
      align: 'end',
      render: (course) => {
        if (course.inDraft) return <span className="table-action"><Badge tone="success">In draft</Badge></span>;
        const tooMany = hours?.remaining != null && course.creditHours > hours.remaining;
        return (
          <Button loading={adding === course.code} variant="secondary" onClick={() => addCourse(course.code)}
                  disabled={!editable || !draft?.mandatorySelected || tooMany || adding === course.code}
                  title={tooMany ? 'Not enough credit hours remain. Approved extra hours are needed.' : undefined}>
            {adding === course.code ? 'Adding…' : 'Add'}
          </Button>
        );
      },
    },
  ];

  // Step 3 lists each draft course once: its details, its groups and, for chosen courses, Remove.
  const draftCourseColumn = {
    key: 'courseCode',
    header: 'Course',
    render: (course) => (
      <span className="draft-course">
        <span><strong>{course.courseCode}</strong> {course.courseName}</span>
        <span className="draft-course-meta">
          {course.mandatory ? <Badge tone="info">Mandatory</Badge> : <Badge>Chosen</Badge>}
          <span className="text-muted text-small">{sentence(course.category)} · {course.creditHours} credit hours</span>
        </span>
      </span>
    ),
  };
  const draftRemoveColumn = {
    key: 'remove',
    header: '',
    align: 'end',
    render: (course) => (course.mandatory ? null : (
      <Button loading={removing === course.courseCode} variant="danger" onClick={() => removeCourse(course.courseCode)}
              disabled={!editable || removing === course.courseCode}>
        {removing === course.courseCode ? 'Removing…' : 'Remove'}
      </Button>
    )),
  };
  const unsaved = mandatoryChanged || noteEdited.current || slotsDirty;
  const busyAny = reviewBusy || saving || Boolean(adding) || Boolean(removing);

  return (
    <>
      <PageHeader
        title={draft?.status === 'Processed' ? 'Processed schedule' : 'Draft schedule'}
        subtitle={data ? `${data.student.fullName} (${data.student.studentId}) · ${data.student.major} · Semester ${data.student.currentSemester}` : undefined}
        meta={draft && <Badge tone={editable ? 'info' : 'neutral'}>{draft.status}</Badge>}
        actions={(
          <div className="toolbar is-flush">
            <Link className="btn btn-secondary" to={`${base}/students/${studentId}`}>Back to student</Link>
            {draft?.status === 'Processed' && (
              <Button disabled={reviewBusy} onClick={() => { setReopeningReason(''); setReopenError(''); setReopenOpen(true); }}>Reopen schedule</Button>
            )}
          </div>
        )}
      />

      {loading && !data && <PageLoader>Loading draft schedule…</PageLoader>}
      {error && <Alert kind="error">{error}</Alert>}

      {data && (
        <>
          {!draft && (
            <Card title="No draft schedule yet">
              <p className="mt-0">Open a draft schedule for this student to start choosing courses.</p>
              <Button loading={saving} onClick={openDraft} disabled={saving}>{saving ? 'Opening…' : 'Open draft schedule'}</Button>
            </Card>
          )}
          {draft && !editable && draft.status !== 'Processed' && <Alert>This schedule is &quot;{draft.status}&quot; and can no longer be edited.</Alert>}
          {draft?.status === 'Processed' && <Alert>Opening this page does not change a finalized schedule. Use Reopen schedule and provide a reason to create an editable revision.</Alert>}
          {draft?.reopeningReason && (
            <Alert>
              <p className="m-0"><strong>Reopening reason</strong></p>
              <p className="pre-wrap m-0">{draft.reopeningReason}</p>
              {draft.reviewRequiredAfterReopen && <p className="mt-2 mb-0">Revise this draft, resolve validation issues and mark it Ready for Student Review. The timetable is hidden from the student until then.</p>}
            </Alert>
          )}
          <ReopenScheduleDialog open={reopenOpen} reason={reopeningReason} onReasonChange={setReopeningReason}
            busy={reviewBusy} error={reopenError} onConfirm={reopenSchedule} onCancel={() => setReopenOpen(false)} />
          {!data.term && <Alert kind="warning">No academic term exists yet, so no courses can be scheduled.</Alert>}

          <div className="draft-layout">
            <div className="draft-steps">
              <Card title="1. Mandatory courses">
                <p className="text-muted mt-0">
                  Failed and unattended courses, unless a removal was approved. Save them before any other course; they use the allowance first.
                  Courses not offered this term stay outstanding.
                </p>
                <Table columns={mandatoryColumns} rows={data.mandatoryCourses.map((c) => ({ ...c, id: c.code }))}
                       empty="This student has no mandatory courses." />
                <div className="toolbar is-flush mt-3 align-center">
                  <Button loading={saving} variant="secondary" onClick={saveMandatory} disabled={!editable || !data.term || saving || (draft.mandatorySelected && !mandatoryChanged)}>
                    {saving ? 'Saving…' : draft?.mandatorySelected ? 'Update mandatory courses' : 'Save mandatory courses'}
                  </Button>
                  <span className="text-muted text-small">{selectedHours} credit hours selected</span>
                </div>
              </Card>

              <Card title="2. Other eligible courses">
                {draft && !draft.mandatorySelected && (
                  <Alert>Save the mandatory courses first. Other courses can be added after them.</Alert>
                )}
                <p className="text-muted mt-0">Completed courses, courses with unmet prerequisites and courses not offered this term are left out.</p>
                <Table columns={eligibleColumns} rows={data.eligibleCourses.map((c) => ({ ...c, id: c.code }))}
                       empty="No other courses are available for this student in this term." />
              </Card>

              {draft && editable && draft.courses.length > 0 && (
                <TimetableSuggestions studentId={studentId} busy={busyAny} onApply={applySuggestion}
                  disabled={mandatoryChanged || slotsDirty}
                  disabledReason={mandatoryChanged ? 'Save the mandatory courses first.' : slotsDirty ? 'Save or undo your group changes first.' : ''} />
              )}

              {draft && (
                <DraftSchedulePreview key={suggestionVersion} courses={draft.courses} editable={editable} busy={saving || reviewBusy} onSave={saveSlots} onDirtyChange={setSlotsDirty}
                  title="3. Draft courses and groups" intro="Pick a lecture, tutorial and lab group for each course, then save the slot assignments."
                  courseColumn={draftCourseColumn} endColumn={draftRemoveColumn}>
                  {draft.bachelorProject && (
                    <p className="mb-0">
                      Bachelor project ({draft.bachelorProject.semester}) is also on this draft and follows the extra-hours approval flow.{' '}
                      <span className="badge-row">
                        <Badge tone="info">{draft.bachelorProject.courseCode} · {draft.bachelorProject.creditHours} credit hours</Badge>
                        <Badge tone={draft.bachelorProject.approvalStatus === 'Approved' ? 'success' : 'warning'}>{draft.bachelorProject.approvalStatus}</Badge>
                        {draft.bachelorProject.paymentStatus && <Badge tone="warning">{draft.bachelorProject.paymentStatus}</Badge>}
                      </span>
                    </p>
                  )}
                </DraftSchedulePreview>
              )}
            </div>

            <aside className="draft-rail" aria-label="Schedule status">
              <Card>
                <div className="card-section">
                  <h2>Term and credit hours</h2>
                  {data.term && (
                    draft?.termLocked ? (
                      <p className="mt-0">Scheduling for <strong>{data.term.name} {data.term.academicYear}</strong>.</p>
                    ) : (
                      <Field as="select" label="Term" name="termId" value={data.term.id}
                             onChange={(event) => setTermId(event.target.value)}
                             hint="The term is fixed once the mandatory courses are saved.">
                        {data.terms.map((t) => <option key={t.id} value={t.id}>{t.name} {t.academicYear}</option>)}
                      </Field>
                    )
                  )}
                  <CreditBudget hours={hours} />
                  {hours.remaining === 0 && <p className="text-muted text-small mb-0 mt-2">No hours remain: more courses need approved extra hours.</p>}
                  {hours.onProbation && (
                    <p className="text-muted text-small mb-0 mt-2">The student is on probation: the allowance is reduced and cannot be increased.</p>
                  )}
                  {user.role === 'Advisor' && editable && !hours.onProbation && (
                    <div className="toolbar is-flush mt-3">
                      <Link className="btn btn-secondary" to={`${base}/students/${studentId}/extra-hours-request`}>Request extra hours</Link>
                    </div>
                  )}
                </div>

                {draft && (
                  <div className="card-section">
                    <h2>Schedule validation</h2>
                    {data.validation?.warnings?.length > 0 && <Alert kind="warning"><p className="mt-0">Courses unavailable this term are not required in this draft:</p>
                      <ul className="mb-0">{data.validation.warnings.map((warning) => <li key={warning.courseCode}>{warning.message}</li>)}</ul></Alert>}
                    {data.validation?.valid
                      ? <Alert kind="success">No blocking validation issues.</Alert>
                      : <><p className="mt-0">Resolve these before sending the schedule for student review:</p>
                        <ul className="draft-issues">{(data.validation?.issues || []).map((issue, index) => <li key={`${issue.code}-${index}`}>{issue.message}</li>)}</ul></>}
                    <div className="toolbar is-flush">
                      <Button variant="secondary" disabled={reviewBusy || saving || Boolean(adding) || Boolean(removing)} onClick={() => reviewAction()}>Refresh validation</Button>
                      <Button variant={SENDABLE.includes(draft.status) ? 'primary' : 'secondary'}
                        disabled={!SENDABLE.includes(draft.status) || !data.validation?.valid || busyAny || unsaved}
                        onClick={() => reviewAction(true)}>Mark Ready for Student Review</Button>
                    </div>
                    {unsaved && <p className="text-muted text-small mt-2 mb-0">Save your course, note and slot changes before sending the schedule for review.</p>}
                  </div>
                )}

                {draft && ['Ready for Student Review', 'Processed'].includes(draft.status) && (
                  <div className="card-section">
                    <h2>Process schedule</h2>
                    {draft.status === 'Ready for Student Review' && <Alert>{draft.studentReviewedAt ? `Student review confirmed on ${formatDateTime(draft.studentReviewedAt)}.` : 'Waiting for the student to review My schedule and confirm their review.'}</Alert>}
                    {draft.status === 'Processed' ? <Alert kind="success">This schedule is finalized. The student can view and download it.</Alert> : <>
                      <p className="mt-0">Processing finalizes the timetable. Validation issues, pending slot-change requests and required approvals or payment choices must be resolved first.</p>
                      {data.processing?.issues?.length > 0 && <ul className="draft-issues">{data.processing.issues.map((issue, index) => <li key={`${issue.code}-${index}`}>{issue.message}</li>)}</ul>}
                      <Button onClick={processSchedule} disabled={!data.processing?.canProcess || busyAny || mandatoryChanged || noteEdited.current}>Process schedule</Button>
                    </>}
                  </div>
                )}

                {draft && (
                  <div className="card-section">
                    <h2>Save and continue later</h2>
                    {draft.outstanding.length ? (
                      <>
                        <p className="mt-0 mb-2">Still to do:</p>
                        <ul className="draft-issues">{draft.outstanding.map((step) => <li key={step}>{step}</li>)}</ul>
                      </>
                    ) : <p className="mt-0">Course selection is saved.</p>}
                    <Field as="textarea" label="Draft note (optional)" name="draftNote" rows="3" maxLength={1000} value={note}
                           disabled={!editable}
                           onChange={(event) => { noteEdited.current = true; setNote(event.target.value); }}
                           hint="For whoever continues this schedule." />
                    <div className="toolbar is-flush align-center">
                      <Button loading={saving} variant="secondary" onClick={saveDraft} disabled={!editable || saving}>{saving ? 'Saving…' : 'Save draft'}</Button>
                      <span className="text-muted text-small">
                        {draft.savedAt
                          ? `Last saved ${formatDateTime(draft.savedAt)}${draft.savedBy ? ` by ${draft.savedBy}` : ''}`
                          : 'Not saved yet'}
                      </span>
                    </div>
                  </div>
                )}

                <div className="card-section">
                  <h2>Student&apos;s scheduling preferences</h2>
                  {preferencesError ? <Alert kind="error">{preferencesError}</Alert>
                    : preferences === undefined ? <p className="text-muted m-0" role="status">Loading…</p>
                      : !preferences || !preferences.items?.length ? (
                        <p className="text-muted m-0">The student has not submitted any preferences. Build the schedule from the academic rules alone.</p>
                      ) : (
                        <>
                          <p className="text-muted text-small mt-0">Meet these when feasible, in priority order. Academic rules come first.</p>
                          <ol className="draft-preferences">
                            {preferences.items.map((item, index) => (
                              <li key={`${item.type}-${index}`}><strong>{TYPE_LABELS[item.type] || item.type}:</strong> {describePreference(item)}</li>
                            ))}
                          </ol>
                          {preferences.note && <p className="pre-wrap mb-0">Note from the student: {preferences.note}</p>}
                        </>
                      )}
                </div>
              </Card>
            </aside>
          </div>
        </>
      )}
    </>
  );
}
