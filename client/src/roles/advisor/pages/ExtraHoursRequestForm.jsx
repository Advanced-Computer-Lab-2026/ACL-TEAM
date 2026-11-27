import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { PageHeader, Card, Alert, Badge, Button, Field, Table, StatGrid, PageLoader } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { useToast, withToast } from '../../../feedback/ToastContext';
import { CATEGORY_LABEL, DECISION_TONE, egp, day, hoursText } from '../../shared/extraHoursFormat';

// Req 83 - Advisor: request extra credit hours for an advising student and choose the
// courses and the hours for each. The server checks eligibility and calculates the cost;
// the totals here are a preview of the same rules.
// Route: /advisor/students/:studentId/extra-hours-request

const requestColumns = [
  {
    key: 'code', header: 'Request',
    render: (r) => (
      <>
        <Link className="text-nowrap" to={`/advisor/extra-hours-requests/${r._id}`}>{r.code}</Link><br />
        <span className="text-muted text-small text-nowrap">{r.term ? `${r.term.name} ${r.term.academicYear}` : '—'}</span>
      </>
    ),
  },
  {
    key: 'items', header: 'Courses and hours',
    render: (r) => r.items.map((item) => <span key={item.code} className="text-nowrap">{item.code} · {hoursText(item.creditHours)}<br /></span>),
  },
  { key: 'totalCost', header: 'Total cost', render: (r) => <span className="text-nowrap">{egp(r.totalCost)}</span> },
  { key: 'decision', header: 'Coordinator decision', render: (r) => <Badge tone={DECISION_TONE[r.decision.status] || 'neutral'}>{r.decision.status}</Badge> },
  { key: 'submittedAt', header: 'Submitted', render: (r) => <span className="text-nowrap">{day(r.submittedAt)}</span> },
];

export default function ExtraHoursRequestForm() {
  const { studentId } = useParams();
  const toast = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [chosen, setChosen] = useState([]); // codes of the chosen courses, in the order chosen
  const [hours, setHours] = useState({}); // course code -> requested hours (text from the input)
  const [note, setNote] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [sending, setSending] = useState(false);

  const load = useCallback(async () => {
    setError('');
    try {
      const { data: form } = await api.get(`/extra-hours-requests/options/${encodeURIComponent(studentId)}`);
      setData(form);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load the extra-hours request form'));
    } finally {
      setLoading(false);
    }
  }, [studentId]);

  useEffect(() => { load(); }, [load]);

  const backTo = `/advisor/students/${studentId}`;
  const header = (subtitle) => (
    <PageHeader title="Request extra hours" subtitle={subtitle}
      actions={<Link className="btn btn-secondary" to={backTo}>Back to student</Link>} />
  );

  if (loading) return <>{header()}<PageLoader>Loading the extra-hours request form…</PageLoader></>;
  if (!data) return <>{header()}<Alert kind="error">{error}</Alert></>;

  const { student, term, eligibility: check, blockers, courses, prices } = data;
  const byCode = new Map(courses.map((course) => [course.code, course]));
  const blocked = blockers.length > 0;

  // Hours the draft can still take before going over the student's current limit.
  const freeHours = Math.max(0, (check.allowance ?? 0) + check.committedHours - check.currentHours);
  const hourError = (course, value) => {
    const n = Number(value);
    return Number.isInteger(n) && n >= 1 && n <= course.creditHours ? '' : `Enter a whole number from 1 to ${course.creditHours}`;
  };

  // `fits`: the course fits in the hours still free before it, so it may not need extra hours.
  let room = freeHours;
  const lines = chosen.map((code) => {
    const course = byCode.get(code);
    const valid = !hourError(course, hours[code]);
    const n = valid ? Number(hours[code]) : 0;
    const fits = room >= course.creditHours;
    room += n - course.creditHours;
    return { course, hours: n, subtotal: n * course.pricePerHour, valid, fits };
  });
  const requestedHours = lines.reduce((sum, line) => sum + line.hours, 0);
  const totalCost = lines.reduce((sum, line) => sum + line.subtotal, 0);
  const totalHours = (check.allowance ?? 0) + check.committedHours + requestedHours;
  const overMax = check.maxAllowedHours != null && totalHours > check.maxAllowedHours;
  const allValid = lines.every((line) => line.valid);

  // A newly chosen course is pre-filled with its hours that do not fit in the free hours left.
  const toggle = (course) => {
    setFieldErrors({});
    if (chosen.includes(course.code)) {
      setChosen(chosen.filter((code) => code !== course.code));
      return;
    }
    const room = freeHours + chosen.reduce((sum, code) => sum + (Number(hours[code]) || 0) - byCode.get(code).creditHours, 0);
    const suggested = Math.min(course.creditHours, Math.max(1, course.creditHours - Math.max(0, room)));
    setChosen([...chosen, course.code]);
    setHours({ ...hours, [course.code]: String(suggested) });
  };

  const submit = async (event) => {
    event.preventDefault();
    if (!chosen.length || !allValid || overMax || blocked) return;
    setSending(true);
    setFieldErrors({});
    try {
      await withToast(toast, () => api.post('/extra-hours-requests', {
        studentId: student._id,
        items: lines.map((line) => ({ courseCode: line.course.code, hours: line.hours })),
        note,
      }), {
        success: (res) => res.data.message,
        error: 'Could not send the extra-hours request',
      });
      setChosen([]);
      setHours({});
      setNote('');
      await load();
    } catch (err) {
      setFieldErrors(err.response?.data?.errors || {});
    } finally {
      setSending(false);
    }
  };

  const courseColumns = [
    {
      key: 'select',
      header: 'Include',
      render: (course) => (
        <input type="checkbox" aria-label={`Include ${course.code} ${course.name}`} checked={chosen.includes(course.code)}
               disabled={blocked || Boolean(course.requestedIn) || sending} onChange={() => toggle(course)} />
      ),
    },
    { key: 'code', header: 'Course code', render: (course) => <span className="text-nowrap">{course.code}</span> },
    { key: 'name', header: 'Course name' },
    {
      key: 'mandatory', header: 'Type',
      render: (course) => (course.mandatory ? <Badge tone="warning">Mandatory</Badge> : CATEGORY_LABEL[course.category] || course.category),
    },
    { key: 'creditHours', header: 'Credit hours' },
    {
      key: 'price',
      header: 'Price per hour',
      render: (course) => <><span className="text-nowrap">{egp(course.pricePerHour)}</span><br /><span className="text-muted text-small">{course.repeated ? 'Repeated course' : 'New course'}</span></>,
    },
    { key: 'requestedIn', header: 'Status', render: (course) => (course.requestedIn ? <Badge tone="info">In {course.requestedIn}</Badge> : '—') },
  ];

  const costColumns = [
    { key: 'code', header: 'Course', render: (line) => `${line.course.code} · ${line.course.name}` },
    { key: 'type', header: 'Price type', render: (line) => (line.course.repeated ? 'Repeated' : 'New') },
    { key: 'hours', header: 'Hours', render: (line) => (line.valid ? line.hours : '—') },
    { key: 'price', header: 'Price per hour', render: (line) => egp(line.course.pricePerHour) },
    { key: 'subtotal', header: 'Subtotal', render: (line) => (line.valid ? egp(line.subtotal) : '—') },
  ];

  return (
    <>
      {header(`${student.fullName} · ${student.studentId}${term ? ` · ${term.name} ${term.academicYear}` : ''}`)}
      {error && <Alert kind="error">{error}</Alert>}
      {blocked && (
        <Alert kind="warning">
          <strong>A request cannot be sent right now.</strong>
          <ul className="list-compact">{blockers.map((text) => <li key={text}>{text}</li>)}</ul>
        </Alert>
      )}

      <Card title="Credit hours this term">
        <StatGrid items={[
          { label: 'Standard allowance', value: check.standardAllowance },
          { label: 'Hours in the draft', value: check.currentHours },
          { label: 'Extra hours approved or requested', value: check.committedHours },
          { label: 'Maximum hours', value: check.maxAllowedHours },
          { label: 'Extra hours left', value: check.availableHours },
        ]} />
        <h3 className="section-title">Eligibility checks</h3>
        <ul className="list-compact">{check.notes.map((text) => <li key={text}>{text}</li>)}</ul>
        <p className="text-muted text-small mb-0">
          Repeated-course hours cost {egp(prices.repeated)} each and new-course hours {egp(prices.new)} each.
          The Coordinator decides on the request; the hours are only added after approval and payment.
        </p>
      </Card>

      <form onSubmit={submit} noValidate>
        <Card title="1. Choose the courses">
          <p className="text-muted mt-0">
            Courses the student can take {term ? `in ${term.name} ${term.academicYear}` : 'this term'} that are not in the draft yet.
            Mandatory courses were failed or not attended before, so they are charged as repeated courses.
          </p>
          <Table columns={courseColumns} rows={courses.map((course) => ({ ...course, id: course.code }))}
                 empty="There are no courses left to request extra hours for in this term." />
        </Card>

        {lines.length > 0 && (
          <Card title="2. Hours for each course">
            <p className="text-muted mt-0">
              {hoursText(freeHours)} {freeHours === 1 ? 'is' : 'are'} still free in the student&apos;s limit, so each course is filled in with the hours
              that do not fit. Change them if needed.
            </p>
            <div className="form-grid">
              {lines.map(({ course, fits }) => (
                <Field key={course.code} type="number" inputMode="numeric" min="1" max={course.creditHours} step="1"
                       name={`hours-${course.code.replace(/\s+/g, '-')}`} label={`${course.code} · ${course.name}`}
                       hint={`1 to ${course.creditHours} hours · ${egp(course.pricePerHour)} per hour${fits
                         ? '. This course fits in the free hours, so it can be added to the draft without extra hours.'
                         : ''}`}
                       value={hours[course.code] ?? ''} disabled={sending}
                       error={hourError(course, hours[course.code]) || fieldErrors[course.code]}
                       onChange={(event) => setHours({ ...hours, [course.code]: event.target.value })} />
              ))}
            </div>
          </Card>
        )}

        {lines.length > 0 && (
          <Card title="3. Review and send">
            <Table columns={costColumns} rows={lines.map((line) => ({ ...line, id: line.course.code }))} />
            <div className="mt-3">
              <StatGrid items={[
                { label: 'Requested hours', value: requestedHours },
                { label: 'Limit with this request', value: check.maxAllowedHours != null ? `${totalHours} / ${check.maxAllowedHours}` : totalHours },
                { label: 'Total cost', value: egp(totalCost) },
              ]} />
            </div>
            {overMax && (
              <Alert kind="error">
                This request would raise the limit to {totalHours} credit hours, above the {check.maxAllowedHours}-hour maximum.
                Lower the hours or choose fewer courses.
              </Alert>
            )}
            {fieldErrors.items && <Alert kind="error">{fieldErrors.items}</Alert>}
            <Field as="textarea" name="note" label="Note for the Coordinator (optional)" rows={3} maxLength={1000}
                   value={note} disabled={sending} error={fieldErrors.note}
                   hint="For example, why the student needs these hours this term. The student does not see this note."
                   onChange={(event) => setNote(event.target.value)} />
            <div className="toolbar">
              <Button loading={sending} type="submit" disabled={sending || blocked || !allValid || overMax || requestedHours < 1}>
                {sending ? 'Sending…' : 'Send request'}
              </Button>
              <Button variant="danger" disabled={sending} onClick={() => { setChosen([]); setHours({}); setFieldErrors({}); }}>
                Clear choices
              </Button>
            </div>
          </Card>
        )}
      </form>

      <Card title="Requests for this student">
        <Table columns={requestColumns} rows={data.requests} empty="No extra-hours requests have been made for this student yet." />
      </Card>
    </>
  );
}
