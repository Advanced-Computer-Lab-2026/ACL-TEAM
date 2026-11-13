import { useEffect, useState } from 'react';
import { Card, Button, Field, Table, Alert, Badge, EmptyState } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { useToast } from '../../../feedback/ToastContext';
import DuplicateOfferings from './DuplicateOfferings'; // Req 24

// Reqs 25, 26, 27 - Administrator (Member 6): update, delete, publish and unpublish
// course offerings and their lecture / tutorial / lab slots.
// Shown inside Offerings.jsx; create and view (reqs 22, 23) are built there by Member 7.

const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const TYPES = ['Lecture', 'Tutorial', 'Lab'];

const groupsLabel = (groups) => groups.map((g) => `${g.major} ${g.semester}`).join(', ') || '—';
const errorOf = getErrorMessage;
// Failed saves: the message goes to a toast; field errors and timetable clashes stay with the form.
const formProblem = (err) => ({ errors: err.response?.data?.errors, clashes: err.response?.data?.clashes });

// Shows the clash list returned with a 409 timetable conflict
function Problem({ error }) {
  if (!error?.clashes?.length) return null;
  return (
    <Alert kind="error">
      Timetable clashes:
      {error.clashes?.length > 0 && (
        <ul className="mt-2 mb-0">{error.clashes.map((c) => <li key={c}>{c}</li>)}</ul>
      )}
    </Alert>
  );
}

// Inline "are you sure" used before deleting or unpublishing
function Confirm({ text, confirmLabel, onConfirm, onCancel, busy }) {
  return (
    <Alert kind="warning">
      <p className="mt-0">{text}</p>
      <div className="toolbar is-flush">
        <Button variant="danger" onClick={onConfirm} disabled={busy}>{busy ? 'Working…' : confirmLabel}</Button>
        <Button variant="secondary" onClick={onCancel} disabled={busy}>Cancel</Button>
      </div>
    </Alert>
  );
}

// Req 25: instructors and eligible major/semester groups of one offering
function OfferingDetailsForm({ offering, onSaved, onStart }) {
  const toast = useToast();
  const [instructors, setInstructors] = useState(offering.instructors.join(', '));
  const [groups, setGroups] = useState(offering.eligibleGroups.map((g) => ({ ...g })));
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  const setGroup = (i, key, value) => setGroups((gs) => gs.map((g, j) => (j === i ? { ...g, [key]: value } : g)));

  const save = async (e) => {
    e.preventDefault();
    onStart();
    setSaving(true);
    setError(null);
    try {
      const { data } = await api.patch(`/offerings/${offering._id}`, {
        instructors: instructors.split(','),
        eligibleGroups: groups.map((g) => ({ major: g.major, semester: Number(g.semester) })),
      });
      onSaved(data, `Offering '${offering.course.code}' updated`);
    } catch (err) {
      setError(formProblem(err));
      toast.error(errorOf(err, 'Could not save the offering'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save}>
      <Problem error={error} />
      <Field name="instructors" label="Instructors" value={instructors} onChange={(e) => setInstructors(e.target.value)}
             hint="Separate names with commas" error={error?.errors?.instructors} className="input-lg" />

      <p className="field-label">Eligible major / semester groups</p>
      {groups.map((g, i) => (
        <div className="toolbar mb-2" key={i}>
          <Field as="select" name={`major-${i}`} label="Major" value={g.major} onChange={(e) => setGroup(i, 'major', e.target.value)}>
            <option value="CS">CS</option>
            <option value="DMET">DMET</option>
          </Field>
          <Field name={`semester-${i}`} label="Semester" type="number" min="1" max="10" value={g.semester}
                 onChange={(e) => setGroup(i, 'semester', e.target.value)} />
          <Button variant="secondary" onClick={() => setGroups((gs) => gs.filter((_, j) => j !== i))}
                  aria-label={`Remove group ${g.major} ${g.semester}`}>Remove</Button>
        </div>
      ))}
      {error?.errors?.eligibleGroups && <p className="field-error">{error.errors.eligibleGroups}</p>}
      <div className="toolbar">
        <Button variant="secondary" onClick={() => setGroups((gs) => [...gs, { major: 'CS', semester: 1 }])}>Add group</Button>
        <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save details'}</Button>
      </div>
    </form>
  );
}

// Req 25: one lecture, tutorial or lab slot
function SlotForm({ offering, slot, onSaved, onCancel }) {
  const toast = useToast();
  const [values, setValues] = useState({
    type: slot.type, groupNumber: slot.groupNumber, day: slot.day, startTime: slot.startTime,
    endTime: slot.endTime, room: slot.room, maxCapacity: slot.maxCapacity,
  });
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);
  const fe = error?.errors || {};

  const onChange = (e) => setValues((v) => ({ ...v, [e.target.name]: e.target.value }));

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const { data } = await api.patch(`/offerings/${offering._id}/slots/${slot._id}`, {
        ...values, groupNumber: Number(values.groupNumber), maxCapacity: Number(values.maxCapacity),
      });
      onSaved(data, `${values.type} group ${values.groupNumber} of '${offering.course.code}' updated`);
    } catch (err) {
      setError(formProblem(err));
      toast.error(errorOf(err, 'Could not save the slot'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card title={`Edit ${slot.type} group ${slot.groupNumber}`}>
      <form onSubmit={save}>
        <Problem error={error} />
        <div className="toolbar align-start">
          <Field as="select" name="type" label="Type" value={values.type} onChange={onChange} error={fe.type}>
            {TYPES.map((t) => <option key={t}>{t}</option>)}
          </Field>
          <Field name="groupNumber" label="Group number" type="number" min="1" value={values.groupNumber}
                 onChange={onChange} error={fe.groupNumber} />
          <Field as="select" name="day" label="Day" value={values.day} onChange={onChange} error={fe.day}>
            {DAYS.map((d) => <option key={d}>{d}</option>)}
          </Field>
        </div>
        <div className="toolbar align-start">
          <Field name="startTime" label="Start" type="time" value={values.startTime} onChange={onChange} error={fe.startTime} />
          <Field name="endTime" label="End" type="time" value={values.endTime} onChange={onChange} error={fe.endTime} />
          <Field name="room" label="Room" value={values.room} onChange={onChange} error={fe.room} />
          <Field name="maxCapacity" label="Maximum capacity" type="number" min={Math.max(1, slot.assignedCount)}
                 value={values.maxCapacity} onChange={onChange} error={fe.maxCapacity}
                 hint={`${slot.assignedCount} student(s) assigned`} />
        </div>
        <div className="toolbar">
          <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save slot'}</Button>
          <Button variant="secondary" onClick={onCancel} disabled={saving}>Cancel</Button>
        </div>
      </form>
    </Card>
  );
}

// Everything the Administrator can change on one offering
function OfferingPanel({ offering, onChanged, onDeleted, onClose, onClearMessages }) {
  const toast = useToast();
  const [editingSlot, setEditingSlot] = useState(null);
  const [confirm, setConfirm] = useState(null); // { kind: 'slot' | 'offering' | 'unpublish', slot? }
  const [busy, setBusy] = useState(false);
  const code = offering.course.code;

  const saved = (data, message) => {
    setEditingSlot(null);
    onChanged(data, message);
  };

  // Starting something new hides the previous success message
  const start = (next) => { onClearMessages(); next(); };

  const run = async (action) => {
    setBusy(true);
    try {
      await action();
      setConfirm(null);
    } catch (err) {
      toast.error(errorOf(err, `Could not update the ${code} offering`));
      setConfirm(null);
    } finally {
      setBusy(false);
    }
  };

  const deleteSlot = (slot) => run(async () => {
    const { data } = await api.delete(`/offerings/${offering._id}/slots/${slot._id}`);
    onChanged(data, `${slot.type} group ${slot.groupNumber} of '${code}' deleted`);
  });
  const deleteOffering = () => run(async () => {
    const { data } = await api.delete(`/offerings/${offering._id}`);
    onDeleted(`Offering '${code}' deleted`);
  });
  const setPublished = (published) => run(async () => {
    const { data } = await api.patch('/offerings/publication', { ids: [offering._id], published });
    if (data.skipped.length) throw { response: { data: { message: `${code} ${data.skipped[0].reason}.` } } };
    onChanged({ ...offering, published }, `Offering '${code}' ${published ? 'published' : 'unpublished'}`);
  });

  const slotColumns = [
    { key: 'type', header: 'Type' },
    { key: 'groupNumber', header: 'Group' },
    { key: 'day', header: 'Day' },
    { key: 'time', header: 'Time', render: (s) => `${s.startTime} – ${s.endTime}` },
    { key: 'room', header: 'Room' },
    { key: 'cap', header: 'Capacity', render: (s) => `${s.assignedCount} / ${s.maxCapacity}` },
    { key: 'remaining', header: 'Remaining', render: (s) => s.maxCapacity - s.assignedCount },
    {
      key: 'actions', header: '',
      render: (s) => (
        <div className="toolbar is-flush no-wrap">
          <Button variant="secondary" onClick={() => start(() => { setConfirm(null); setEditingSlot(s); })}
                  aria-label={`Edit ${s.type} group ${s.groupNumber}`}>Edit</Button>
          <Button variant="secondary" onClick={() => start(() => { setEditingSlot(null); setConfirm({ kind: 'slot', slot: s }); })}
                  aria-label={`Delete ${s.type} group ${s.groupNumber}`}>Delete</Button>
        </div>
      ),
    },
  ];

  return (
    <Card title={`${code} – ${offering.course.name}`}>
      <div className="toolbar align-center">
        <Badge tone={offering.published ? 'success' : 'warning'}>{offering.published ? 'Published' : 'Draft (unpublished)'}</Badge>
        {offering.published
          ? <Button variant="secondary" onClick={() => start(() => setConfirm({ kind: 'unpublish' }))} disabled={busy}>Unpublish</Button>
          : <Button onClick={() => start(() => setPublished(true))} disabled={busy}>Publish</Button>}
        <Button variant="danger" onClick={() => start(() => setConfirm({ kind: 'offering' }))} disabled={busy}>Delete offering</Button>
        <Button variant="secondary" onClick={onClose}>Back to all offerings</Button>
      </div>

      {confirm?.kind === 'offering' && (
        <Confirm text={`Delete the ${code} offering and all of its slots? This cannot be undone. It is refused if students are assigned.`}
                 confirmLabel="Yes, delete offering" onConfirm={deleteOffering} onCancel={() => setConfirm(null)} busy={busy} />
      )}
      {confirm?.kind === 'unpublish' && (
        <Confirm text={`Unpublish ${code}? It will no longer appear during schedule creation. It is refused if students are already scheduled in it.`}
                 confirmLabel="Yes, unpublish" onConfirm={() => setPublished(false)} onCancel={() => setConfirm(null)} busy={busy} />
      )}

      <h3 className="section-title">Details</h3>
      <OfferingDetailsForm key={offering.updatedAt} offering={offering} onSaved={saved} onStart={onClearMessages} />

      <h3 className="section-title">Lecture, tutorial and lab slots</h3>
      {confirm?.kind === 'slot' && (
        <Confirm text={`Delete ${confirm.slot.type} group ${confirm.slot.groupNumber}? It is refused if students are assigned to it.`}
                 confirmLabel="Yes, delete slot" onConfirm={() => deleteSlot(confirm.slot)} onCancel={() => setConfirm(null)} busy={busy} />
      )}
      <Table columns={slotColumns} rows={offering.slots} empty="This offering has no slots yet." />
      {editingSlot && (
        <div className="mt-3">
          <SlotForm key={editingSlot._id} offering={offering} slot={editingSlot} onSaved={saved} onCancel={() => setEditingSlot(null)} />
        </div>
      )}
    </Card>
  );
}

export default function OfferingManagement({ initialTermId = '' }) {
  const toast = useToast();
  const [terms, setTerms] = useState([]);
  const [termId, setTermId] = useState(initialTermId);
  const [offerings, setOfferings] = useState([]);
  const [selected, setSelected] = useState([]); // ids ticked for bulk publish
  const [openId, setOpenId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [problems, setProblems] = useState([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [copying, setCopying] = useState(false); // req 24 panel open

  useEffect(() => {
    api.get('/terms')
      .then(({ data }) => {
        setTerms(data);
        // Start on the term running today, otherwise the newest one
        const now = new Date();
        const current = data.find((t) => new Date(t.termStart) <= now && now <= new Date(t.termEnd));
        if (data.length) {
          const requested = data.find((t) => t._id === initialTermId);
          setTermId((requested || current || data[0])._id);
        }
      })
      .catch((err) => setError(errorOf(err, 'Could not load academic terms')));
  }, []);

  const load = async (id = termId) => {
    if (!id) return;
    setLoading(true);
    try {
      const { data } = await api.get(`/offerings/manage/term/${id}`);
      setOfferings(data);
      setSelected((s) => s.filter((x) => data.some((o) => o._id === x)));
    } catch (err) {
      setError(errorOf(err, 'Could not load course offerings'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setOpenId(null);
    setSelected([]);
    load(termId);
  }, [termId]); // eslint-disable-line react-hooks/exhaustive-deps

  const clearMessages = () => { setProblems([]); setError(''); };

  const publish = async (ids, published) => {
    clearMessages();
    setBusy(true);
    try {
      const { data } = await api.patch('/offerings/publication', { ids, published });
      toast.success(data.message);
      setProblems(data.skipped.map((s) => `${s.code} was not ${published ? 'published' : 'unpublished'}: it ${s.reason}.`));
      setSelected([]);
      await load();
    } catch (err) {
      toast.error(errorOf(err, 'Could not change the publication status'));
    } finally {
      setBusy(false);
    }
  };

  const open = offerings.find((o) => o._id === openId);
  const allIds = offerings.map((o) => o._id);
  const toggle = (id) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const columns = [
    {
      key: 'pick',
      header: (
        <input type="checkbox" aria-label="Select all offerings" checked={selected.length > 0 && selected.length === allIds.length}
               onChange={(e) => setSelected(e.target.checked ? allIds : [])} />
      ),
      render: (o) => (
        <input type="checkbox" aria-label={`Select ${o.course.code}`} checked={selected.includes(o._id)}
               onChange={() => toggle(o._id)} onClick={(e) => e.stopPropagation()} />
      ),
    },
    { key: 'course', header: 'Course', render: (o) => <><strong>{o.course.code}</strong> {o.course.name}</> },
    { key: 'instructors', header: 'Instructors', render: (o) => o.instructors.join(', ') || '—' },
    { key: 'groups', header: 'Eligible groups', render: (o) => groupsLabel(o.eligibleGroups) },
    { key: 'slots', header: 'Slots', render: (o) => o.slots.length },
    {
      key: 'status', header: 'Status',
      render: (o) => <Badge tone={o.published ? 'success' : 'warning'}>{o.published ? 'Published' : 'Draft'}</Badge>,
    },
    {
      key: 'manage', header: '',
      render: (o) => <Button variant="secondary" onClick={() => { clearMessages(); setOpenId(o._id); }}
                             aria-label={`Manage ${o.course.code}`}>Manage</Button>,
    },
  ];

  // After a copy, show the target term so the new drafts can be reviewed and published
  const showCopied = (targetId) => {
    setOpenId(null);
    if (targetId === termId) load(targetId);
    else setTermId(targetId);
  };

  return (
    <>
      {copying && terms.length > 0 && (
        <DuplicateOfferings terms={terms} defaultTargetId={termId} onCopied={showCopied} onClose={() => setCopying(false)} />
      )}

      <Card title="Manage offerings">
        <div className="toolbar">
          <Field as="select" name="term" label="Academic term" value={termId} onChange={(e) => { clearMessages(); setTermId(e.target.value); }}>
            {terms.length === 0 && <option value="">No terms yet</option>}
            {terms.map((t) => <option key={t._id} value={t._id}>{t.name} {t.academicYear}</option>)}
          </Field>
          {!copying && terms.length > 1 && (
            <Button variant="secondary" onClick={() => setCopying(true)}>Copy from a previous term</Button>
          )}
        </div>
        <p className="field-hint mb-3">
          Only published offerings can be used for scheduling. Offerings with students assigned cannot be deleted or unpublished.
        </p>

        {problems.length > 0 && (
          <Alert kind="warning"><ul className="m-0">{problems.map((p) => <li key={p}>{p}</li>)}</ul></Alert>
        )}
        {error && <Alert kind="error">{error}</Alert>}

        {!open && (loading ? (
          <Alert>Loading offerings…</Alert>
        ) : offerings.length === 0 ? (
          !error && <EmptyState>No course offerings in this term yet.</EmptyState>
        ) : (
          <>
            <Table columns={columns} rows={offerings} />
            <div className="toolbar mt-3 is-flush">
              <Button onClick={() => publish(selected, true)} disabled={busy || !selected.length}>
                Publish selected ({selected.length})
              </Button>
              <Button variant="secondary" onClick={() => publish(selected, false)} disabled={busy || !selected.length}>
                Unpublish selected
              </Button>
              <Button variant="secondary" onClick={() => publish(allIds, true)} disabled={busy}>Publish all in term</Button>
            </div>
          </>
        ))}
      </Card>

      {open && (
        <OfferingPanel
          offering={open}
          onClose={() => setOpenId(null)}
          onClearMessages={clearMessages}
          onChanged={(data, message) => {
            toast.success(message);
            setOfferings((list) => list.map((o) => (o._id === data._id ? data : o)));
          }}
          onDeleted={(message) => { setOpenId(null); toast.success(message); load(); }}
        />
      )}
    </>
  );
}
