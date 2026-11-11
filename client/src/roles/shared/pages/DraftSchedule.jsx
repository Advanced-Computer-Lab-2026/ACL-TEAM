import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader, Card, Table, Badge, Alert, Button, Field, StatGrid } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { useToast } from '../../../feedback/ToastContext';
import { useAuth } from '../../../context/AuthContext';
import { ROLE_PATHS } from '../../roleConfig';

// Advisor, Coordinator - build an advising student's draft schedule.
// Req 63: select the mandatory courses first; they use up the credit-hour allowance.
// Req 70: view the other courses the student is eligible to take in the term.
// Req 71: add an eligible non-mandatory course to the draft.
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

  const apply = useCallback((result) => {
    setData(result);
    setSelected(result.mandatoryCourses.filter((course) => course.selected).map((course) => course.code));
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

  const draft = data?.draft;
  const editable = Boolean(draft?.editable);
  const hours = data?.hours;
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
  ];

  return (
    <>
      <PageHeader
        title="Draft schedule"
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
          {!data.term && <Alert kind="warning">No academic term exists yet, so no courses can be scheduled.</Alert>}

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
              { label: 'Allowed hours', value: hours.allowance },
              { label: 'Approved extra hours', value: hours.approvedExtraHours },
              { label: 'Selected hours', value: hours.selected },
              { label: 'Remaining hours', value: hours.remaining },
            ]} />
            {hours.onProbation && (
              <p className="text-muted mb-0">The student is on probation: the allowance is reduced and cannot be increased.</p>
            )}
          </Card>

          <Card title="1. Mandatory courses">
            <p className="text-muted mt-0">
              Failed and unattended courses are mandatory unless a removal was approved. Select them before any other course;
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
            <Card title="Courses in the draft">
              <Table columns={draftColumns} rows={draft.courses.map((c) => ({ ...c, id: c.courseCode }))}
                     empty="No courses have been added yet." />
              {draft.bachelorProject && (
                <p className="text-muted mb-0">
                  Bachelor project ({draft.bachelorProject.semester}) is also on this draft and follows the extra-hours approval flow.
                </p>
              )}
            </Card>
          )}
        </>
      )}
    </>
  );
}
