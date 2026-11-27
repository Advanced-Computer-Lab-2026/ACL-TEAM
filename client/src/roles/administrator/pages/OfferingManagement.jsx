import { useEffect, useRef, useState } from 'react';
import { Card, Button, Field, Table, Alert, Badge, EmptyState, ConfirmDialog, ExpandableSearch, FilterPanel, EditButton, PageLoader } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { useToast } from '../../../feedback/ToastContext';
import DuplicateOfferings from './DuplicateOfferings'; // Req 24

// Reqs 25, 26, 27 - Administrator (Member 6): update, delete, publish and unpublish
// course offerings and their lecture / tutorial / lab slots.
// Shown inside Offerings.jsx; create and view (reqs 22, 23) are built there by Member 7.

const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const TYPES = ['Lecture', 'Tutorial', 'Lab'];

const groupsLabel = (groups) => groups.map((g) => `${g.major} ${g.semester}`).join(', ') || '—';
const offeringMajors = (offering) => [...new Set(offering.eligibleGroups.map((g) => g.major))];
// The semesters a course opens in: each eligible major's earliest semester (CSEN 202 opens from
// semester 2; DMET 502 from semester 5 for DMET and 7 for CS). [null] when no group is eligible yet.
const startSemesters = (offering) => {
  const earliest = {};
  offering.eligibleGroups.forEach((g) => { earliest[g.major] = Math.min(earliest[g.major] ?? Infinity, g.semester); });
  const semesters = [...new Set(Object.values(earliest))].sort((a, b) => a - b);
  return semesters.length ? semesters : [null];
};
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

// A table checkbox with a 44px click area around it. Its clicks stay off the row, which opens the offering.
function Check({ label, checked, onChange }) {
  return (
    <label className="check-hit" onClick={(event) => event.stopPropagation()}>
      <input type="checkbox" aria-label={label} checked={checked} onChange={onChange} />
    </label>
  );
}

// Seats taken in a slot, as a figure and a thin bar; the bar turns amber when the slot is nearly full.
function SeatFill({ assigned, max }) {
  const share = max > 0 ? Math.min(assigned / max, 1) : 0;
  return (
    <span className={`seat-fill${share >= 0.9 ? ' is-full' : ''}`}>
      <span>{assigned} / {max} <span className="text-muted">· {Math.max(max - assigned, 0)} left</span></span>
      <span className="seat-bar" aria-hidden="true"><span style={{ '--fill': `${share * 100}%` }} /></span>
    </span>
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
      {/* Instructors on the left, eligible groups beside them, so the form stays short. Save details sits
          at the bottom of the left column, level with Add group. */}
      <div className="offering-details-grid">
        <div className="offering-details-main">
          <Field name="instructors" label="Instructors" value={instructors} onChange={(e) => setInstructors(e.target.value)}
                 hint="Separate names with commas" error={error?.errors?.instructors} className="input-lg" />
          <div className="toolbar">
            <Button loading={saving} type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save details'}</Button>
          </div>
        </div>

        <div>
          <p className="field-label">Eligible major / semester groups</p>
          {groups.map((g, i) => (
            <div className="toolbar mb-2 offering-group-row" key={i}>
              <Field as="select" name={`major-${i}`} label="Major" value={g.major} onChange={(e) => setGroup(i, 'major', e.target.value)}>
                <option value="CS">CS</option>
                <option value="DMET">DMET</option>
              </Field>
              <Field name={`semester-${i}`} label="Semester" type="number" min="1" max="10" value={g.semester}
                     onChange={(e) => setGroup(i, 'semester', e.target.value)} />
              <Button variant="danger" onClick={() => setGroups((gs) => gs.filter((_, j) => j !== i))}
                      aria-label={`Remove group ${g.major} ${g.semester}`}>Remove</Button>
            </div>
          ))}
          {error?.errors?.eligibleGroups && <p className="field-error">{error.errors.eligibleGroups}</p>}
          <div className="toolbar">
            <Button variant="secondary" onClick={() => setGroups((gs) => [...gs, { major: 'CS', semester: 1 }])}>Add group</Button>
          </div>
        </div>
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
          <Button loading={saving} type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save slot'}</Button>
          <Button variant="danger" onClick={onCancel} disabled={saving}>Cancel</Button>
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

  // Slots shown group by group (lecture, tutorial and lab of group 1, then group 2, …), each in
  // lecture, tutorial, lab order and then by day and time.
  const slotGroups = [...new Set(offering.slots.map((s) => s.groupNumber))].sort((a, b) => a - b).map((groupNumber) => ({
    groupNumber,
    slots: offering.slots.filter((s) => s.groupNumber === groupNumber).sort((a, b) => (
      TYPES.indexOf(a.type) - TYPES.indexOf(b.type) || DAYS.indexOf(a.day) - DAYS.indexOf(b.day) || a.startTime.localeCompare(b.startTime)
    )),
  }));
  const slotColumns = [
    { key: 'type', header: 'Type' },
    { key: 'day', header: 'Day' },
    { key: 'time', header: 'Time', render: (s) => `${s.startTime} – ${s.endTime}` },
    { key: 'room', header: 'Room' },
    { key: 'cap', header: 'Capacity', render: (s) => <SeatFill assigned={s.assignedCount} max={s.maxCapacity} /> },
    {
      key: 'actions', header: '',
      render: (s) => (
        <div className="toolbar is-flush no-wrap">
          <EditButton onClick={() => start(() => { setConfirm(null); setEditingSlot(s); })}
                      aria-label={`Edit ${s.type} group ${s.groupNumber}`} />
          <Button variant="danger" onClick={() => start(() => { setEditingSlot(null); setConfirm({ kind: 'slot', slot: s }); })}
                  aria-label={`Delete ${s.type} group ${s.groupNumber}`}>Delete</Button>
        </div>
      ),
    },
  ];

  const dialog = confirm && {
    offering: { title: `Delete the ${code} offering?`, confirmLabel: 'Yes, delete offering', onConfirm: deleteOffering,
      message: 'All of its slots are deleted too. This cannot be undone. It is refused if students are assigned.' },
    unpublish: { title: `Unpublish ${code}?`, confirmLabel: 'Yes, unpublish', onConfirm: () => setPublished(false), variant: 'danger',
      message: 'It will no longer appear during schedule creation. It is refused if students are already scheduled in it.' },
    slot: { title: `Delete ${confirm.slot?.type} group ${confirm.slot?.groupNumber}?`, confirmLabel: 'Yes, delete slot',
      onConfirm: () => deleteSlot(confirm.slot), message: 'It is refused if students are assigned to it.' },
  }[confirm.kind];

  return (
    <Card title={`${code} – ${offering.course.name}`}>
      <div className="toolbar align-center">
        <Button variant="secondary" onClick={onClose} autoFocus>Back to all offerings</Button>
        <Badge tone={offering.published ? 'success' : 'warning'}>{offering.published ? 'Published' : 'Draft'}</Badge>
        <div className="offering-panel-end">
          {offering.published
            ? <Button variant="danger" onClick={() => start(() => setConfirm({ kind: 'unpublish' }))} disabled={busy}>Unpublish</Button>
            : <Button onClick={() => start(() => setPublished(true))} disabled={busy}>Publish</Button>}
          <Button variant="danger" onClick={() => start(() => setConfirm({ kind: 'offering' }))} disabled={busy}>Delete offering</Button>
        </div>
      </div>
      <ConfirmDialog open={Boolean(dialog)} title={dialog?.title || ''} message={dialog?.message} confirmLabel={dialog?.confirmLabel}
                     confirmVariant={dialog?.variant || 'danger'} busy={busy} busyLabel="Working…"
                     onConfirm={dialog?.onConfirm} onCancel={() => setConfirm(null)} />

      <h3 className="section-title">Details</h3>
      <OfferingDetailsForm key={offering.updatedAt} offering={offering} onSaved={saved} onStart={onClearMessages} />

      <h3 className="section-title">Lecture, tutorial and lab slots</h3>
      {slotGroups.length ? slotGroups.map(({ groupNumber, slots }) => (
        <section key={groupNumber} className="slot-group">
          <h4 className="section-title">Group {groupNumber}</h4>
          <Table label={`Group ${groupNumber} slots`} columns={slotColumns} rows={slots} tableClassName="slots-table" />
        </section>
      )) : <EmptyState>This offering has no slots yet.</EmptyState>}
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
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [major, setMajor] = useState('');
  const [semesterChoice, setSemesterChoice] = useState(''); // '' = the first semester; 'none' = no eligible groups
  const returnFocusTo = useRef(null); // { code, semester } of the row that gets focus back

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

  const query = search.trim().toLowerCase();
  const visible = offerings.filter((o) => {
    if (status && (status === 'published') !== Boolean(o.published)) return false;
    if (major && !offeringMajors(o).includes(major)) return false;
    return !query || [o.course.code, o.course.name, ...o.instructors].some((text) => text?.toLowerCase().includes(query));
  });
  const majors = [...new Set(offerings.flatMap(offeringMajors))].sort();
  // One semester at a time, chosen from the Semester list (every semester in the term, in order;
  // courses with no eligible groups come last). Each option counts the offerings matching the search and filters.
  const bySemester = [...new Set(offerings.flatMap(startSemesters))]
    .sort((a, b) => (a ?? Infinity) - (b ?? Infinity))
    .map((semester) => ({
      semester,
      value: semester ? String(semester) : 'none',
      title: semester ? `Semester ${semester}` : 'No eligible groups yet',
      rows: visible.filter((o) => startSemesters(o).includes(semester)).sort((a, b) => a.course.code.localeCompare(b.course.code)),
    }));
  const shown = bySemester.find((group) => group.value === semesterChoice) || bySemester[0];
  const publishedCount = offerings.filter((o) => o.published).length;
  const draftCount = offerings.length - publishedCount;
  const activeFilters = [status, major].filter(Boolean).length;

  // An offering can be listed under two semesters, so remember which row opened it.
  const openFrom = useRef(null);
  const openOffering = (offering, semester) => { clearMessages(); openFrom.current = { code: offering.course.code, semester }; setOpenId(offering._id); };
  const closeOffering = () => { returnFocusTo.current = openFrom.current; setOpenId(null); };
  useEffect(() => {
    if (openId || !returnFocusTo.current) return;
    const { code, semester } = returnFocusTo.current;
    document.querySelector(`[data-semester="${semester ?? ''}"] tr[aria-label="Manage ${code}"]`)?.focus();
    returnFocusTo.current = null;
  }, [openId]);

  // The header checkbox selects or clears the offerings of its own semester table.
  const columnsFor = (rows, title) => {
    const ids = rows.map((o) => o._id);
    const allSelected = ids.every((id) => selected.includes(id));
    return [
    {
      key: 'pick',
      header: (
        <Check label={`Select all ${title.toLowerCase()} offerings`} checked={allSelected}
               onChange={(e) => setSelected((s) => (e.target.checked
                 ? [...new Set([...s, ...ids])] : s.filter((id) => !ids.includes(id))))} />
      ),
      render: (o) => <Check label={`Select ${o.course.code}`} checked={selected.includes(o._id)} onChange={() => toggle(o._id)} />,
    },
    { key: 'course', header: 'Course', render: (o) => <span className="offering-course"><strong>{o.course.code}</strong><span>{o.course.name}</span></span> },
    { key: 'instructors', header: 'Instructors', render: (o) => o.instructors.join(', ') || '—' },
    { key: 'groups', header: 'Eligible groups', render: (o) => groupsLabel(o.eligibleGroups) },
    { key: 'slots', header: 'Slots', render: (o) => o.slots.length },
    {
      key: 'status', header: 'Status',
      render: (o) => <Badge tone={o.published ? 'success' : 'warning'}>{o.published ? 'Published' : 'Draft'}</Badge>,
    },
    ];
  };

  // After a copy, show the target term so the new drafts can be reviewed and published
  const showCopied = (targetId) => {
    setOpenId(null);
    if (targetId === termId) load(targetId);
    else setTermId(targetId);
  };

  return (
    <>
      {problems.length > 0 && (
        <Alert kind="warning"><ul className="m-0">{problems.map((p) => <li key={p}>{p}</li>)}</ul></Alert>
      )}
      {error && <Alert kind="error">{error}</Alert>}

      {!open && copying && terms.length > 0 && (
        <DuplicateOfferings terms={terms} defaultTargetId={termId} onCopied={showCopied} onClose={() => setCopying(false)} />
      )}

      {!open && <Card title="Manage offerings">
        <div className="toolbar">
          <Field as="select" name="term" label="Academic term" value={termId} onChange={(e) => { clearMessages(); setTermId(e.target.value); }}>
            {terms.length === 0 && <option value="">No terms yet</option>}
            {terms.map((t) => <option key={t._id} value={t._id}>{t.name} {t.academicYear}</option>)}
          </Field>
          {bySemester.length > 0 && (
            <Field as="select" name="offering-semester-view" label="Semester" value={shown.value}
                   onChange={(e) => setSemesterChoice(e.target.value)}>
              {bySemester.map(({ value, title, rows }) => (
                <option key={value} value={value}>{title} ({rows.length})</option>
              ))}
            </Field>
          )}
          {!copying && terms.length > 1 && (
            <Button variant="secondary" onClick={() => setCopying(true)}>Copy from a previous term</Button>
          )}
        </div>
        <p className="field-hint mb-3">
          Only published offerings can be used for scheduling. Offerings with students assigned cannot be deleted or unpublished.
        </p>

        {loading ? (
          (offerings.length ? <Alert>Loading offerings…</Alert> : <PageLoader>Loading offerings…</PageLoader>)
        ) : offerings.length === 0 ? (
          !error && <EmptyState>No course offerings in this term yet.</EmptyState>
        ) : (
          <>
            <div className="offerings-controls">
              <ExpandableSearch label="Search" name="offering-search" value={search} onChange={(e) => setSearch(e.target.value)}
                                onClear={() => setSearch('')} placeholder="Course code, name or instructor" autoComplete="off" />
              <FilterPanel activeCount={activeFilters}>
                <div className="toolbar">
                  <Field as="select" name="offering-status" label="Status" value={status} onChange={(e) => setStatus(e.target.value)}>
                    <option value="">All</option>
                    <option value="published">Published</option>
                    <option value="draft">Draft</option>
                  </Field>
                  <Field as="select" name="offering-major" label="Eligible major" value={major} onChange={(e) => setMajor(e.target.value)}>
                    <option value="">All</option>
                    {majors.map((m) => <option key={m} value={m}>{m}</option>)}
                  </Field>
                </div>
                <div className="toolbar is-flush">
                  <Button variant="danger" onClick={() => { setStatus(''); setMajor(''); }} disabled={!activeFilters}>Clear filters</Button>
                </div>
              </FilterPanel>
            </div>
            <div className="offerings-bulk">
              <p className="result-count" aria-live="polite">
                <strong>{visible.length} of {offerings.length} offerings</strong>
                <span className="text-muted">· {publishedCount} published · {draftCount} draft{draftCount === 1 ? '' : 's'}</span>
              </p>
              <div className="toolbar is-flush align-center">
                <span className="text-muted">{selected.length} selected</span>
                {/* Primary only once something is picked, so the page's one primary action stays New offering. */}
                <Button variant={selected.length ? 'primary' : 'secondary'} onClick={() => publish(selected, true)}
                        disabled={busy || !selected.length}>Publish selected</Button>
                <Button variant="danger" onClick={() => publish(selected, false)} disabled={busy || !selected.length}>
                  Unpublish selected
                </Button>
                <Button variant="secondary" onClick={() => publish(allIds, true)} disabled={busy}>Publish all in term</Button>
              </div>
            </div>
            {shown && (
              <section key={shown.value} className="offering-semester" data-semester={shown.semester ?? ''}>
                <h3 className="section-title">
                  {shown.title} <span className="text-muted">· {shown.rows.length} offering{shown.rows.length === 1 ? '' : 's'}</span>
                </h3>
                {shown.rows.length
                  ? <Table label={`${shown.title} offerings`} columns={columnsFor(shown.rows, shown.title)} rows={shown.rows} rowKey={(o) => o._id}
                           onRowClick={(o) => openOffering(o, shown.semester)} rowLabel={(o) => `Manage ${o.course.code}`}
                           tableClassName="offerings-table" />
                  : <EmptyState>No offerings in this semester match the search and filters.</EmptyState>}
              </section>
            )}
          </>
        )}
      </Card>}

      {open && (
        <OfferingPanel
          offering={open}
          onClose={closeOffering}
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
