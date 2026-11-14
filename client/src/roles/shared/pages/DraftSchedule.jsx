import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader, Card, Table, Badge, Alert, Button, Field, StatGrid, ReopenScheduleDialog } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { useToast } from '../../../feedback/ToastContext';
import { useAuth } from '../../../context/AuthContext';
import { ROLE_PATHS } from '../../roleConfig';
import DraftSchedulePreview from '../components/DraftSchedulePreview';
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
    { key: 'status', header: 'Outcome', render: (course) => <Badge tone={outcomeTone(course.status)}>{course.status}</Badge> },
    { key: 'grade', header: 'Grade', render: (course) => course.grade || '—' },
    { key: 'creditHours', header: 'Credit hours' },
    {
      key: 'offeredInTerm',
      header: 'Offered this term',
      render: (course) => (course.offeredInTerm ? 'Yes' : <Badge tone="warning">Not offered</Badge>),
    },
  ];

  const eligibleColumns = [
    { key: 'code', header: 'Course code' },
    { key: 'name', header: 'Course name' },
    { key: 'category', header: 'Type' },
    { key: 'recommendedSemester', header: 'Semester', render: (course) => course.recommendedSemester || '—' },
    { key: 'creditHours', header: 'Credit hours' },
    {
      key: 'action',
      header: '',
      render: (course) => {
        if (course.inDraft) return <Badge tone="success">In draft</Badge>;
        const tooMany = hours?.remaining != null && course.creditHours > hours.remaining;
        return (
          <Button variant="secondary" onClick={() => addCourse(course.code)}
                  disabled={!editable || !draft?.mandatorySelected || tooMany || adding === course.code}
                  title={tooMany ? 'Not enough credit hours remain. Approved extra hours are needed.' : undefined}>
            {adding === course.code ? 'Adding…' : 'Add'}
          </Button>
        );
      },
    },
  ];

  const draftColumns = [
    { key: 'courseCode', header: 'Course code' },
    { key: 'courseName', header: 'Course name' },
    { key: 'category', header: 'Type' },
    { key: 'creditHours', header: 'Credit hours' },
    {
      key: 'mandatory',
      header: 'Kind',
      render: (course) => (course.mandatory ? <Badge tone="warning">Mandatory</Badge> : <Badge>Chosen</Badge>),
    },
    {
      key: 'remove',
      header: '',
      render: (course) => (course.mandatory ? null : (
        <Button variant="secondary" onClick={() => removeCourse(course.courseCode)}
                disabled={!editable || removing === course.courseCode}>
          {removing === course.courseCode ? 'Removing…' : 'Remove'}
        </Button>
      )),
    },
  ];

  return (
    <>
      <PageHeader
        title={draft?.status === 'Processed' ? 'Processed schedule' : 'Draft schedule'}
        subtitle={data ? `${data.student.fullName} (${data.student.studentId}) · ${data.student.major} · Semester ${data.student.currentSemester}` : undefined}
        meta={draft && <Badge tone={editable ? 'info' : 'neutral'}>{draft.status}</Badge>}
        actions={<Link className="btn btn-secondary" to={`${base}/students/${studentId}`}>Back to student</Link>}
      />

      {loading && !data && <Alert>Loading draft schedule…</Alert>}
      {error && <Alert kind="error">{error}</Alert>}

      {data && (
        <>
          {!draft && (
            <Card title="No draft schedule yet">
              <p className="mt-0">Open a draft schedule for this student to start choosing courses.</p>
              <Button onClick={openDraft} disabled={saving}>{saving ? 'Opening…' : 'Open draft schedule'}</Button>
            </Card>
          )}
          {draft && !editable && <Alert>This schedule is &quot;{draft.status}&quot; and can no longer be edited.</Alert>}
          {draft?.status === 'Processed' && <Alert>Opening this page does not change a finalized schedule. Use Reopen schedule and provide a reason to create an editable revision.</Alert>}
          {draft?.reopeningReason && <Card title="Reopening reason">
            <p className="pre-wrap">{draft.reopeningReason}</p>
            {draft.reviewRequiredAfterReopen && <Alert>Revise this draft, resolve validation issues and mark it Ready for Student Review. The timetable is hidden from the student until then.</Alert>}
          </Card>}
          {draft?.status === 'Processed' && <Card title="Reopen processed schedule">
            <p>Provide a reason to return this schedule to Draft for revision.</p>
            <Button disabled={reviewBusy} onClick={() => { setReopeningReason(''); setReopenError(''); setReopenOpen(true); }}>Reopen schedule</Button>
          </Card>}
          <ReopenScheduleDialog open={reopenOpen} reason={reopeningReason} onReasonChange={setReopeningReason}
            busy={reviewBusy} error={reopenError} onConfirm={reopenSchedule} onCancel={() => setReopenOpen(false)} />
          {!data.term && <Alert kind="warning">No academic term exists yet, so no courses can be scheduled.</Alert>}

          {draft && <Card title="Schedule validation">
            {data.validation?.warnings?.length > 0 && <Alert kind="warning"><p>Courses unavailable this term are not required in this draft:</p>
              <ul>{data.validation.warnings.map((warning) => <li key={warning.courseCode}>{warning.message}</li>)}</ul></Alert>}
            {data.validation?.valid
              ? <Alert kind="success">No blocking validation issues.</Alert>
              : <><p>Resolve every issue before sending this schedule for student review.</p>
                <ul>{(data.validation?.issues || []).map((issue, index) => <li key={`${issue.code}-${index}`}>{issue.message}</li>)}</ul></>}
            <div className="toolbar is-flush">
              <Button variant="secondary" disabled={reviewBusy || saving || Boolean(adding) || Boolean(removing)} onClick={() => reviewAction()}>Refresh validation</Button>
              <Button disabled={!['Draft', 'Reopened', 'Pending Approval'].includes(draft.status) || !data.validation?.valid || reviewBusy || saving || Boolean(adding) || Boolean(removing) || mandatoryChanged || noteEdited.current || slotsDirty}
                onClick={() => reviewAction(true)}>Mark Ready for Student Review</Button>
            </div>
            {(mandatoryChanged || noteEdited.current || slotsDirty) && <p>Save your course, note and slot changes before sending the schedule for review.</p>}
          </Card>}
          {draft && ['Ready for Student Review', 'Processed'].includes(draft.status) && <Card title="Process schedule">
            {draft.status === 'Ready for Student Review' && <Alert>{draft.studentReviewedAt ? `Student review confirmed on ${new Date(draft.studentReviewedAt).toLocaleString()}.` : 'Waiting for the student to review My schedule and confirm their review.'}</Alert>}
            {draft.status === 'Processed' ? <Alert kind="success">This schedule is finalized. The student can view and download it.</Alert> : <>
              <p>Processing finalizes the assigned timetable. Resolve all validation issues, pending slot-change requests and required approvals or payment choices first.</p>
              <ul>{(data.processing?.issues || []).map((issue, index) => <li key={`${issue.code}-${index}`}>{issue.message}</li>)}</ul>
              <Button onClick={processSchedule} disabled={!data.processing?.canProcess || reviewBusy || saving || Boolean(adding) || Boolean(removing) || mandatoryChanged || noteEdited.current}>Process schedule</Button>
            </>}
          </Card>}

          <Card title="Student's scheduling preferences">
            {preferencesError ? <Alert kind="error">{preferencesError}</Alert>
              : preferences === undefined ? <p className="text-muted m-0" role="status">Loading…</p>
                : !preferences || !preferences.items?.length ? (
                  <p className="text-muted m-0">The student has not submitted any preferences. Build the schedule from the academic rules alone.</p>
                ) : (
                  <>
                    <p className="text-muted mt-0">Satisfy these when feasible, in priority order. Academic and scheduling rules always come first.</p>
                    <ol className="mb-0">
                      {preferences.items.map((item, index) => (
                        <li key={`${item.type}-${index}`}><strong>{TYPE_LABELS[item.type] || item.type}:</strong> {describePreference(item)}</li>
                      ))}
                    </ol>
                    {preferences.note && <p className="pre-wrap mb-0">Note from the student: {preferences.note}</p>}
                  </>
                )}
          </Card>

          <Card title="Term and credit hours">
            {data.term && (
              draft?.termLocked ? (
                <p className="mt-0">Scheduling for <strong>{data.term.name} {data.term.academicYear}</strong>.</p>
              ) : (
                <Field as="select" label="Term" name="termId" className="input-md" value={data.term.id}
                       onChange={(event) => setTermId(event.target.value)}
                       hint="The term is fixed once the mandatory courses are saved.">
                  {data.terms.map((t) => <option key={t.id} value={t.id}>{t.name} {t.academicYear}</option>)}
                </Field>
              )
            )}
            <StatGrid items={[
              { label: 'Selected hours', value: hours.selected },
              { label: 'Allowed hours', value: hours.allowance },
              { label: 'Extra hours (used / approved)', value: `${hours.extraHoursUsed} / ${hours.approvedExtraHours}` },
              { label: 'Remaining hours', value: hours.remaining },
            ]} />
            <p className="text-muted text-small mb-0">
              {hours.mandatoryHours} of the selected hours are mandatory courses, which use up the allowance first.
              {hours.remaining === 0 && ' No hours remain: more courses need approved extra hours.'}
            </p>
            {hours.onProbation && (
              <p className="text-muted mb-0">The student is on probation: the allowance is reduced and cannot be increased.</p>
            )}
            {user.role === 'Advisor' && editable && !hours.onProbation && (
              <div className="toolbar is-flush mt-3">
                <Link className="btn btn-secondary" to={`${base}/students/${studentId}/extra-hours-request`}>Request extra hours</Link>
              </div>
            )}
          </Card>

          <Card title="1. Mandatory courses">
            <p className="text-muted mt-0">
              Failed and unattended courses offered this term are mandatory unless a removal was approved. Unavailable courses remain outstanding for a later term. Select available mandatory courses before any other course;
              they use up the allowance first.
            </p>
            <Table columns={mandatoryColumns} rows={data.mandatoryCourses.map((c) => ({ ...c, id: c.code }))}
                   empty="This student has no mandatory courses." />
            <div className="toolbar is-flush mt-3 align-center">
              <Button onClick={saveMandatory} disabled={!editable || !data.term || saving || (draft.mandatorySelected && !mandatoryChanged)}>
                {saving ? 'Saving…' : draft?.mandatorySelected ? 'Update mandatory courses' : 'Save mandatory courses'}
              </Button>
              <span className="text-muted text-small">{selectedHours} credit hours selected</span>
            </div>
          </Card>

          <Card title="2. Other eligible courses">
            {draft && !draft.mandatorySelected && (
              <Alert>Save the mandatory courses first. Other courses can be added after them.</Alert>
            )}
            <p className="text-muted mt-0">
              Completed courses, courses with unmet prerequisites and courses not offered in this term are not shown.
            </p>
            <Table columns={eligibleColumns} rows={data.eligibleCourses.map((c) => ({ ...c, id: c.code }))}
                   empty="No other courses are available for this student in this term." />
          </Card>

          {draft && (
            <Card title="Save and continue later">
              {draft.outstanding.length ? (
                <>
                  <p className="mt-0">Still to do before the schedule is complete:</p>
                  <ul>{draft.outstanding.map((step) => <li key={step}>{step}</li>)}</ul>
                </>
              ) : <p className="mt-0">Course selection is saved. Check schedule validation before sending for review.</p>}
              <Field as="textarea" label="Draft note (optional)" name="draftNote" rows="3" maxLength={1000} value={note}
                     disabled={!editable}
                     onChange={(event) => { noteEdited.current = true; setNote(event.target.value); }}
                     hint="Leave a note for whoever continues this schedule. Course changes are kept as you make them." />
              <div className="toolbar is-flush align-center">
                <Button onClick={saveDraft} disabled={!editable || saving}>{saving ? 'Saving…' : 'Save draft'}</Button>
                <span className="text-muted text-small">
                  {draft.savedAt
                    ? `Last saved ${new Date(draft.savedAt).toLocaleString()}${draft.savedBy ? ` by ${draft.savedBy}` : ''}`
                    : 'Not saved as a draft yet'}
                </span>
              </div>
            </Card>
          )}

          {draft && (
            <Card title="Courses in the draft">
              <Table columns={draftColumns} rows={draft.courses.map((c) => ({ ...c, id: c.courseCode }))}
                     empty="No courses have been added yet." />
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
            </Card>
          )}

          {draft && <DraftSchedulePreview courses={draft.courses} bachelorProject={draft.bachelorProject} editable={editable} busy={saving || reviewBusy} onSave={saveSlots} onDirtyChange={setSlotsDirty} />}
        </>
      )}
    </>
  );
}
