import { useEffect, useMemo, useState } from 'react';
import { Card, Button, Field, Table, Alert, Badge, EmptyState } from '../../../ui';
import WeeklySchedule from '../../shared/components/WeeklySchedule';
import api, { getErrorMessage } from '../../../api';
import { useToast } from '../../../feedback/ToastContext';

// Req 28, 29 - Coordinator: the create / edit form for one standard schedule template.
const TYPES = ['Lecture', 'Tutorial', 'Lab'];

const termLabel = (t) => `${t.name} ${t.academicYear}`;
const toMinutes = (time) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};
const slotLabel = (s) => `Group ${s.groupNumber} · ${s.day} ${s.startTime}–${s.endTime} · ${s.room}`;

// { offeringId: { Lecture: slotId, Tutorial: slotId, Lab: slotId } } from saved slotIds
function selectionsFrom(template, offeringsById) {
  const result = {};
  for (const course of template?.courses || []) {
    const offering = offeringsById.get(String(course.offering));
    const picked = {};
    for (const slotId of course.slotIds || []) {
      const slot = offering?.slots.find((s) => String(s._id) === String(slotId))
        || course.slots?.find((s) => String(s._id) === String(slotId));
      if (slot) picked[slot.type] = String(slot._id);
    }
    result[String(course.offering)] = picked;
  }
  return result;
}

export default function TemplateForm({ template, terms, onSaved, onCancel }) {
  const isEdit = Boolean(template);
  const [header, setHeader] = useState({
    term: template?.term?._id || template?.term || terms[0]?._id || '',
    major: template?.major || 'CS',
    semester: template?.semester ? String(template.semester) : '',
    groupNumber: template?.groupNumber ? String(template.groupNumber) : '',
    status: template?.status || 'Draft',
  });
  const [offerings, setOfferings] = useState([]);
  const [offeringsError, setOfferingsError] = useState('');
  const [loadingOfferings, setLoadingOfferings] = useState(false);
  const [order, setOrder] = useState((template?.courses || []).map((c) => String(c.offering)));
  const [selections, setSelections] = useState({});
  const [addOffering, setAddOffering] = useState('');
  const [errors, setErrors] = useState([]); // validation problems listed with the form
  const toast = useToast();
  const [saving, setSaving] = useState(false);

  const offeringsById = useMemo(() => new Map(offerings.map((o) => [String(o._id), o])), [offerings]);

  // Load the published offerings of the chosen term
  useEffect(() => {
    if (!header.term) return;
    let active = true;
    setLoadingOfferings(true);
    setOfferingsError('');
    api.get('/standard-schedule-groups/templates/offerings', { params: { term: header.term } })
      .then(({ data }) => {
        if (!active) return;
        setOfferings(data.offerings);
        const byId = new Map(data.offerings.map((o) => [String(o._id), o]));
        setSelections((current) => (Object.keys(current).length ? current : selectionsFrom(template, byId)));
      })
      .catch((err) => active && setOfferingsError(err.response?.data?.message || 'Could not load course offerings'))
      .finally(() => active && setLoadingOfferings(false));
    return () => { active = false; };
  }, [header.term, template]);

  const changeHeader = (e) => {
    const { name, value } = e.target;
    if (name === 'term' && value !== header.term) {
      // Offerings belong to one term, so the course list starts over
      setOrder([]);
      setSelections({});
    }
    setHeader((h) => ({ ...h, [name]: value }));
  };

  // Offerings eligible for this major + semester are listed first
  const semester = Number(header.semester);
  const isEligible = (o) => o.eligibleGroups.some((g) => g.major === header.major && g.semester === semester);
  const available = offerings
    .filter((o) => !order.includes(String(o._id)))
    .sort((a, b) => Number(isEligible(b)) - Number(isEligible(a)));

  const addCourse = () => {
    if (!addOffering) return;
    const offering = offeringsById.get(addOffering);
    const picked = {};
    // Pre-select the group matching the template's study group when it exists
    for (const type of TYPES) {
      const match = offering?.slots.find((s) => s.type === type && String(s.groupNumber) === header.groupNumber);
      if (match) picked[type] = String(match._id);
    }
    setOrder((o) => [...o, addOffering]);
    setSelections((s) => ({ ...s, [addOffering]: picked }));
    setAddOffering('');
  };

  const removeCourse = (id) => {
    setOrder((o) => o.filter((x) => x !== id));
    setSelections((s) => {
      const next = { ...s };
      delete next[id];
      return next;
    });
  };

  const pickSlot = (offeringId, type, slotId) =>
    setSelections((s) => ({ ...s, [offeringId]: { ...s[offeringId], [type]: slotId } }));

  // Selected slots with their course, for the clash warning and the preview
  const chosen = order.flatMap((id) => {
    const offering = offeringsById.get(id);
    if (!offering) return [];
    return TYPES.map((type) => offering.slots.find((s) => String(s._id) === selections[id]?.[type]))
      .filter(Boolean)
      .map((slot) => ({ slot, code: offering.course?.code || 'Course', name: offering.course?.name || '' }));
  });

  const clashes = [];
  for (let i = 0; i < chosen.length; i += 1) {
    for (let j = i + 1; j < chosen.length; j += 1) {
      const a = chosen[i];
      const b = chosen[j];
      if (a.slot.day === b.slot.day
        && toMinutes(a.slot.startTime) < toMinutes(b.slot.endTime)
        && toMinutes(b.slot.startTime) < toMinutes(a.slot.endTime)) {
        clashes.push(`${a.code} ${a.slot.type} overlaps ${b.code} ${b.slot.type} on ${a.slot.day}`);
      }
    }
  }

  const preview = order.map((id) => {
    const offering = offeringsById.get(id);
    const slotsOf = (type) => chosen.filter((c) => c.code === offering?.course?.code && c.slot.type === type).map((c) => c.slot);
    return {
      code: offering?.course?.code || '',
      name: offering?.course?.name || '',
      schedule: { lecture: slotsOf('Lecture'), tutorial: slotsOf('Tutorial'), lab: slotsOf('Lab') },
    };
  });

  const submit = async (e) => {
    e.preventDefault();
    setErrors([]);
    setSaving(true);
    const payload = {
      term: header.term,
      major: header.major,
      semester: Number(header.semester),
      groupNumber: Number(header.groupNumber),
      status: header.status,
      courses: order.map((id) => ({ offering: id, slotIds: Object.values(selections[id] || {}).filter(Boolean) })),
    };
    try {
      const { data } = isEdit
        ? await api.put(`/standard-schedule-groups/templates/${template._id}`, payload)
        : await api.post('/standard-schedule-groups/templates', payload);
      onSaved(data.template, `Schedule template '${data.template.name}' ${isEdit ? 'updated' : 'created'}`);
    } catch (err) {
      setErrors(err.response?.data?.errors || []);
      toast.error(getErrorMessage(err, 'Could not save the template'));
    } finally {
      setSaving(false);
    }
  };

  const courseColumns = [
    {
      key: 'course',
      header: 'Course',
      render: (row) => (
        <>
          <strong>{row.offering.course?.code}</strong> {row.offering.course?.name}
          {!isEligible(row.offering) && header.semester && <> <Badge tone="warning">Other major/semester</Badge></>}
        </>
      ),
    },
    ...TYPES.map((type) => ({
      key: type,
      header: type,
      render: (row) => {
        const options = row.offering.slots.filter((s) => s.type === type);
        if (!options.length) return <span className="field-hint">Not offered</span>;
        return (
          <select
            aria-label={`${row.offering.course?.code} ${type.toLowerCase()} group`}
            value={selections[row.id]?.[type] || ''}
            onChange={(e) => pickSlot(row.id, type, e.target.value)}
          >
            <option value="">Choose…</option>
            {options.map((s) => <option key={s._id} value={s._id}>{slotLabel(s)}</option>)}
          </select>
        );
      },
    })),
    {
      key: 'remove',
      header: '',
      render: (row) => <Button variant="danger" onClick={() => removeCourse(row.id)}>Remove</Button>,
    },
  ];
  const courseRows = order
    .map((id) => ({ id, _id: id, offering: offeringsById.get(id) }))
    .filter((row) => row.offering);
  const missing = order.filter((id) => !offeringsById.get(id) && !loadingOfferings);

  return (
    <form onSubmit={submit} noValidate>
      <Card title={isEdit ? `Edit ${template.name}` : 'New schedule template'}>
        <div className="toolbar align-start">
          <Field label="Academic term" as="select" name="term" value={header.term} onChange={changeHeader}>
            {terms.map((t) => <option key={t._id} value={t._id}>{termLabel(t)}</option>)}
          </Field>
          <Field label="Major" as="select" name="major" value={header.major} onChange={changeHeader}>
            <option value="CS">CS</option>
            <option value="DMET">DMET</option>
          </Field>
          <Field label="Semester" name="semester" type="number" min="1" max="10" value={header.semester} onChange={changeHeader} />
          <Field label="Study group" name="groupNumber" type="number" min="1" value={header.groupNumber} onChange={changeHeader} />
          <Field label="Status" as="select" name="status" value={header.status} onChange={changeHeader}
                 hint="Only published templates can be assigned to students">
            <option value="Draft">Draft</option>
            <option value="Published">Published</option>
          </Field>
        </div>

        <h3 className="section-title">Courses</h3>
        {offeringsError && <Alert kind="error">{offeringsError}</Alert>}
        {missing.length > 0 && (
          <Alert kind="warning">
            {missing.length} saved course(s) are no longer published in this term. Remove them or re-publish the offering before saving.
          </Alert>
        )}
        <div className="toolbar align-start">
          <Field label="Add a published course offering" as="select" name="addOffering" value={addOffering}
                 onChange={(e) => setAddOffering(e.target.value)} disabled={loadingOfferings || !available.length}
                 hint={loadingOfferings ? 'Loading offerings…' : (!offerings.length ? 'No published offerings in this term yet' : undefined)}>
            <option value="">Choose a course…</option>
            {available.map((o) => (
              <option key={o._id} value={o._id}>
                {o.course?.code} – {o.course?.name}{isEligible(o) ? '' : ' (other major/semester)'}
              </option>
            ))}
          </Field>
          <Button variant="secondary" onClick={addCourse} disabled={!addOffering}>Add course</Button>
        </div>
        <Table columns={courseColumns} rows={courseRows} empty="No courses yet. Add a published course offering above." />

        {clashes.length > 0 && (
          <Alert kind="warning">
            Time clash: {clashes.join('; ')}. The template cannot be saved until these are fixed.
          </Alert>
        )}
        {errors.length > 0 && (
          <Alert kind="error">
            {errors.length === 1 ? errors[0] : (
              <ul className="list-compact">{errors.map((m) => <li key={m}>{m}</li>)}</ul>
            )}
          </Alert>
        )}

        <div className="confirm-dialog-actions mt-3">
          <Button variant="danger" onClick={onCancel} disabled={saving}>Cancel</Button>
          <Button loading={saving} type="submit" disabled={saving}>{saving ? 'Saving…' : (isEdit ? 'Save changes' : 'Create template')}</Button>
        </div>
      </Card>

      {preview.length > 0
        ? <WeeklySchedule courses={preview} title="Template preview" ariaLabel="Template weekly preview" />
        : <EmptyState>The weekly preview appears once courses are added.</EmptyState>}
    </form>
  );
}
