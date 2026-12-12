import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Badge, Button, Card, Field, FormDialog, PageHeader, PageLoader, StatGrid, Table } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { useToast } from '../../../feedback/ToastContext';

// Term demand planner (Administrator): for each course of a term, the students who need it against
// the seats its offering provides, and the half-empty groups that could be merged.
// A course short of seats gets an "Add group" form; once the group is added the warning clears.

const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const TYPES = ['Lecture', 'Tutorial', 'Lab'];
const people = (count) => `${count} student${count === 1 ? '' : 's'}`;

function AddGroupDialog({ row, onClose, onAdded }) {
  const toast = useToast();
  const [values, setValues] = useState(null);
  const [errors, setErrors] = useState({});
  const [clashes, setClashes] = useState([]);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!row) { setValues(null); return; }
    const type = row.bottleneck || row.seatsByType[0]?.type || 'Lecture';
    setValues({ type, groupNumber: String(row.nextGroupByType?.[type] ?? row.nextGroupNumber ?? 1), day: 'Sunday',
      startTime: '08:15', endTime: '09:45', room: '', maxCapacity: String(Math.max(row.shortfall, 1)) });
    setErrors({});
    setClashes([]);
  }, [row]);

  if (!row || !values) return <FormDialog open={false} title="Add a group" onClose={onClose} />;

  const set = (name) => (event) => {
    const { value } = event.target;
    setValues((old) => ({
      ...old,
      [name]: value,
      // A new session type starts at that type's first free group number.
      ...(name === 'type' ? { groupNumber: String(row.nextGroupByType?.[value] ?? 1) } : {}),
    }));
  };

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setErrors({});
    setClashes([]);
    try {
      await api.post(`/offerings/${row.offeringId}/slots`, {
        ...values, groupNumber: Number(values.groupNumber), maxCapacity: Number(values.maxCapacity),
      });
      toast.success(`${values.type} group ${values.groupNumber} added to ${row.code}`);
      onAdded();
    } catch (err) {
      const data = err.response?.data;
      setErrors(data?.errors || {});
      setClashes(data?.clashes || []);
      // Field errors and timetable clashes are shown in the form; anything else is a toast.
      if (!data?.errors && !data?.clashes) toast.error(getErrorMessage(err, 'Could not add the group'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <FormDialog open title={`Add a group to ${row.code}`} onClose={onClose} busy={saving}>
      <form onSubmit={submit} noValidate>
        <p className="text-muted mt-0">
          {row.shortfall
            ? `${people(row.need)} need ${row.code} and it has ${row.seats} seat${row.seats === 1 ? '' : 's'}: ${people(row.shortfall)} would be left without one.`
            : `${row.code} has ${row.seats} seats for ${people(row.need)}.`}
        </p>
        {clashes.length > 0 && (
          <Alert kind="error">
            <p className="mt-0">This group would clash with the timetable:</p>
            <ul className="list-compact">{clashes.map((clash) => <li key={clash}>{clash}</li>)}</ul>
          </Alert>
        )}
        <div className="form-grid">
          <Field as="select" label="Session type" name="demand-type" value={values.type} onChange={set('type')} error={errors.type}>
            {TYPES.map((type) => <option key={type} value={type}>{type}</option>)}
          </Field>
          <Field label="Group number" name="demand-groupNumber" type="number" min="1" step="1" inputMode="numeric"
                 value={values.groupNumber} onChange={set('groupNumber')} error={errors.groupNumber} />
          <Field as="select" label="Day" name="demand-day" value={values.day} onChange={set('day')} error={errors.day}>
            {DAYS.map((day) => <option key={day} value={day}>{day}</option>)}
          </Field>
          <Field label="Start time" name="demand-startTime" type="time" value={values.startTime} onChange={set('startTime')} error={errors.startTime} />
          <Field label="End time" name="demand-endTime" type="time" value={values.endTime} onChange={set('endTime')} error={errors.endTime} />
          <Field label="Room" name="demand-room" value={values.room} onChange={set('room')} error={errors.room} />
          <Field label="Seats" name="demand-maxCapacity" type="number" min="1" step="1" inputMode="numeric"
                 value={values.maxCapacity} onChange={set('maxCapacity')} error={errors.maxCapacity}
                 hint={row.shortfall ? `At least ${row.shortfall} to cover everyone.` : undefined} />
        </div>
        <div className="toolbar">
          <Button type="submit" loading={saving} disabled={saving}>{saving ? 'Adding…' : 'Add group'}</Button>
          <Button variant="danger" onClick={onClose} disabled={saving}>Cancel</Button>
        </div>
      </form>
    </FormDialog>
  );
}

export default function DemandPlanner() {
  const [terms, setTerms] = useState(null);
  const [termId, setTermId] = useState('');
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [adding, setAdding] = useState(null);
  const [show, setShow] = useState('needed');

  useEffect(() => {
    let active = true;
    api.get('/terms')
      .then(({ data }) => {
        if (!active) return;
        const now = new Date();
        const current = data.find((term) => new Date(term.termStart) <= now && now <= new Date(term.termEnd));
        setTerms(data);
        setTermId((current || data[0])?._id || '');
        if (!data.length) setLoading(false);
      })
      .catch((err) => { if (active) { setError(getErrorMessage(err, 'Could not load the academic terms')); setLoading(false); } });
    return () => { active = false; };
  }, []);

  const load = useCallback(async (id) => {
    setLoading(true);
    setError('');
    try {
      const { data } = await api.get(`/offerings/demand/term/${id}`);
      setReport(data);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load the term demand planner'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { if (termId) load(termId); }, [termId, load]);

  const allRows = (report?.rows || []).map((row) => ({ ...row, id: row.courseId }));
  const rows = allRows.filter((row) => (show === 'short' ? row.shortfall > 0 : show === 'needed' ? row.need > 0 : true));
  const merges = allRows.flatMap((row) => row.merges.map((merge) => ({ ...merge, id: `${row.courseId}-${merge.type}`, code: row.code, name: row.name })));
  const summary = report?.summary;

  const columns = [
    { key: 'code', header: 'Course', render: (row) => <span className="draft-course"><strong>{row.code}</strong><span className="text-muted text-small">{row.name}</span></span> },
    {
      key: 'need',
      header: 'Students who need it',
      render: (row) => (
        <span className="draft-course">
          <strong>{row.need}</strong>
          <span className="text-muted text-small">
            {row.demand.placed} placed · {row.demand.repeating} repeating · {row.demand.onPlan} due this term
          </span>
        </span>
      ),
    },
    {
      key: 'seats',
      header: 'Seats offered',
      render: (row) => (row.offeringId ? (
        <span className="draft-course">
          <strong>{row.seats}</strong>
          <span className="text-muted text-small">
            {row.seatsByType.map((entry) => `${entry.type} ${entry.seats}`).join(' · ') || 'No slots yet'}
          </span>
        </span>
      ) : '—'),
    },
    {
      key: 'status',
      header: 'Balance',
      render: (row) => {
        if (row.status === 'no-offering') return <Badge tone="danger">No offering · {people(row.need)} waiting</Badge>;
        if (row.shortfall) return <Badge tone="danger">Short by {row.shortfall}{row.bottleneck ? ` · ${row.bottleneck.toLowerCase()} seats` : ''}</Badge>;
        return <Badge tone="success">Enough seats · {row.spare} spare</Badge>;
      },
    },
    { key: 'published', header: 'Offering', render: (row) => (!row.offeringId ? '—' : row.published ? 'Published' : <Badge tone="warning">Not published</Badge>) },
    {
      key: 'action',
      header: '',
      align: 'end',
      render: (row) => (row.offeringId
        ? <Button variant="secondary" onClick={() => setAdding(row)} aria-label={`Add a group to ${row.code}`}>Add group</Button>
        : <Link className="btn btn-secondary" to="/administrator/offerings">Create offering</Link>),
    },
  ];

  const mergeColumns = [
    { key: 'code', header: 'Course', render: (merge) => <span className="draft-course"><strong>{merge.code}</strong><span className="text-muted text-small">{merge.name}</span></span> },
    { key: 'type', header: 'Session type' },
    { key: 'message', header: 'Groups that fit together' },
    { key: 'combined', header: 'After merging', render: (merge) => `${merge.combined} of ${merge.capacity} seats used` },
  ];

  return (
    <>
      <PageHeader
        title="Term demand planner"
        subtitle="See how many students need each course against the seats offered, and add a group where seats run short."
        actions={<Button variant="secondary" onClick={() => termId && load(termId)} disabled={loading || !termId}>Refresh</Button>}
      />

      {terms && terms.length > 0 && (
        <div className="toolbar">
          <Field as="select" label="Academic term" name="demand-term" value={termId} onChange={(event) => setTermId(event.target.value)}>
            {terms.map((term) => <option key={term._id} value={term._id}>{term.name} {term.academicYear}</option>)}
          </Field>
          <Field as="select" label="Show" name="demand-show" value={show} onChange={(event) => setShow(event.target.value)}>
            <option value="needed">Courses students need</option>
            <option value="short">Courses short of seats</option>
            <option value="all">All courses</option>
          </Field>
        </div>
      )}

      {error && <Alert kind="error">{error}</Alert>}
      {loading && !report && <PageLoader>Loading term demand…</PageLoader>}
      {terms && terms.length === 0 && !error && <Alert kind="warning">No academic term exists yet. Create a term first.</Alert>}

      {!error && report && summary && (
        <>
          <StatGrid
            items={[
              { label: 'Courses', value: summary.courses },
              { label: 'Courses short of seats', value: summary.shortfalls },
              { label: 'Students without a seat', value: summary.studentsWithoutSeat },
              { label: 'Groups that could merge', value: summary.mergeCandidates },
            ]}
          />

          {summary.shortfalls > 0
            ? <Alert kind="warning">{summary.shortfalls} course{summary.shortfalls === 1 ? ' is' : 's are'} short of seats. They are listed first; add a group to clear the warning.</Alert>
            : summary.courses > 0 && <Alert kind="success">Every course has enough seats for the students who need it.</Alert>}
          {!report.cohortDemand && <Alert>This is a Summer or past term, so only students already placed and students repeating a course are counted.</Alert>}

          <Card title={`Demand and seats for ${report.term.name} ${report.term.academicYear}`}>
            {loading && <Alert>Refreshing…</Alert>}
            <Table columns={columns} rows={rows} label="Course demand and seats"
                   empty={show === 'short' ? 'No course is short of seats in this term.'
                     : show === 'needed' ? 'No student needs a course in this term yet.' : 'No course is offered or needed in this term yet.'} />
          </Card>

          <Card title="Half-empty groups">
            <p className="text-muted mt-0">Groups that are at most half full and fit into one another, while still leaving a seat for everyone who needs the course.</p>
            <Table columns={mergeColumns} rows={merges} label="Groups that could be merged"
                   empty="No groups can be merged in this term." />
          </Card>
        </>
      )}

      <AddGroupDialog row={adding} onClose={() => setAdding(null)} onAdded={() => { setAdding(null); load(termId); }} />
    </>
  );
}
