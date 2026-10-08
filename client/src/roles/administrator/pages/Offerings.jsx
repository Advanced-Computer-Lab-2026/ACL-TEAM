import { useEffect, useState } from 'react';
import { PageHeader, Card, Button, Field, Alert } from '../../../ui';
import api from '../../../api';
import OfferingManagement from './OfferingManagement'; // Reqs 25-27 (Member 6)

const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const TYPES = ['Lecture', 'Tutorial', 'Lab'];
const newSlot = () => ({
  type: 'Lecture', groupNumber: 1, day: 'Sunday', startTime: '08:15', endTime: '09:45', room: '', maxCapacity: 30,
});

function CreateOffering({ onCreated }) {
  const [terms, setTerms] = useState([]);
  const [courses, setCourses] = useState([]);
  const [values, setValues] = useState({ term: '', course: '', instructors: '', slots: [newSlot()] });
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([api.get('/terms'), api.get('/courses')])
      .then(([termResponse, courseResponse]) => {
        setTerms(termResponse.data);
        setCourses(courseResponse.data);
        const now = new Date();
        const current = termResponse.data.find((term) => new Date(term.termStart) <= now && now <= new Date(term.termEnd));
        const term = current || termResponse.data[0];
        setValues((old) => ({ ...old, term: term?._id || '' }));
      })
      .catch((err) => setError(err.response?.data || { message: 'Could not load courses and academic terms' }));
  }, []);

  const selectedTerm = terms.find((term) => term._id === values.term);
  const availableCourses = selectedTerm
    ? courses.filter((course) => (course.offeringSeason || []).includes(selectedTerm.name))
    : courses;

  useEffect(() => {
    if (values.course && !availableCourses.some((course) => course._id === values.course)) {
      setValues((old) => ({ ...old, course: '' }));
    }
  }, [values.term]); // eslint-disable-line react-hooks/exhaustive-deps

  const updateSlot = (index, field, value) => setValues((old) => ({
    ...old,
    slots: old.slots.map((slot, slotIndex) => (slotIndex === index ? { ...slot, [field]: value } : slot)),
  }));

  const addSlot = () => setValues((old) => ({
    ...old,
    slots: [...old.slots, { ...newSlot(), groupNumber: old.slots.filter((slot) => slot.type === 'Lecture').length + 1 }],
  }));

  const submit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const { data } = await api.post('/offerings', {
        ...values,
        instructors: values.instructors.split(','),
        slots: values.slots.map((slot) => ({
          ...slot, groupNumber: Number(slot.groupNumber), maxCapacity: Number(slot.maxCapacity),
        })),
      });
      setValues((old) => ({ ...old, course: '', instructors: '', slots: [newSlot()] }));
      onCreated(`${data.course.code} offering created as a draft.`, values.term);
    } catch (err) {
      setError(err.response?.data || { message: 'Could not create the course offering' });
    } finally {
      setSaving(false);
    }
  };

  const fieldError = (name) => error?.errors?.[name];

  return (
    <Card title="Create an offering">
      <p className="field-hint">Create the draft with its initial slots. You can edit details and publish it below.</p>
      {error && (
        <Alert kind="error">
          {error.message}
          {error.clashes?.length > 0 && <ul>{error.clashes.map((clash) => <li key={clash}>{clash}</li>)}</ul>}
        </Alert>
      )}
      <form onSubmit={submit}>
        <div className="toolbar" style={{ alignItems: 'flex-start' }}>
          <Field as="select" name="create-term" label="Academic term" value={values.term}
                 onChange={(e) => setValues((old) => ({ ...old, term: e.target.value }))} error={fieldError('term')}>
            <option value="">Choose a term</option>
            {terms.map((term) => <option key={term._id} value={term._id}>{term.name} {term.academicYear}</option>)}
          </Field>
          <Field as="select" name="create-course" label="Course" value={values.course}
                 onChange={(e) => setValues((old) => ({ ...old, course: e.target.value }))} error={fieldError('course')}>
            <option value="">Choose a course</option>
            {availableCourses.map((course) => <option key={course._id} value={course._id}>{course.code} – {course.name}</option>)}
          </Field>
          <Field name="create-instructors" label="Instructors (optional)" value={values.instructors}
                 onChange={(e) => setValues((old) => ({ ...old, instructors: e.target.value }))} hint="Separate names with commas" />
        </div>

        <h3 style={{ fontSize: '1rem' }}>Initial slots</h3>
        {values.slots.map((slot, index) => (
          <div key={index} className="toolbar" style={{ alignItems: 'flex-start', borderBottom: '1px solid var(--color-border)', paddingBottom: 'var(--space-2)' }}>
            <Field as="select" name={`type-${index}`} label="Type" value={slot.type}
                   onChange={(e) => updateSlot(index, 'type', e.target.value)} error={fieldError(`slots.${index}.type`)}>
              {TYPES.map((type) => <option key={type}>{type}</option>)}
            </Field>
            <Field name={`group-${index}`} label="Group" type="number" min="1" value={slot.groupNumber}
                   onChange={(e) => updateSlot(index, 'groupNumber', e.target.value)} error={fieldError(`slots.${index}.groupNumber`)} />
            <Field as="select" name={`day-${index}`} label="Day" value={slot.day}
                   onChange={(e) => updateSlot(index, 'day', e.target.value)} error={fieldError(`slots.${index}.day`)}>
              {DAYS.map((day) => <option key={day}>{day}</option>)}
            </Field>
            <Field name={`start-${index}`} label="Start" type="time" value={slot.startTime}
                   onChange={(e) => updateSlot(index, 'startTime', e.target.value)} error={fieldError(`slots.${index}.startTime`)} />
            <Field name={`end-${index}`} label="End" type="time" value={slot.endTime}
                   onChange={(e) => updateSlot(index, 'endTime', e.target.value)} error={fieldError(`slots.${index}.endTime`)} />
            <Field name={`room-${index}`} label="Room" value={slot.room}
                   onChange={(e) => updateSlot(index, 'room', e.target.value)} error={fieldError(`slots.${index}.room`)} />
            <Field name={`capacity-${index}`} label="Capacity" type="number" min="1" value={slot.maxCapacity}
                   onChange={(e) => updateSlot(index, 'maxCapacity', e.target.value)} error={fieldError(`slots.${index}.maxCapacity`)} />
            {values.slots.length > 1 && (
              <Button variant="secondary" onClick={() => setValues((old) => ({ ...old, slots: old.slots.filter((_, i) => i !== index) }))}>
                Remove
              </Button>
            )}
          </div>
        ))}
        {fieldError('slots') && <p className="field-error">{fieldError('slots')}</p>}
        <div className="toolbar" style={{ marginTop: 'var(--space-3)' }}>
          <Button variant="secondary" onClick={addSlot}>Add slot</Button>
          <Button type="submit" disabled={saving || !values.term || !values.course}>{saving ? 'Creating…' : 'Create draft offering'}</Button>
        </div>
      </form>
    </Card>
  );
}

// Req 22, 23, 25, 26, 27 - Administrator
export default function Offerings() {
  const [managementVersion, setManagementVersion] = useState(0);
  const [managementTerm, setManagementTerm] = useState('');
  const [notice, setNotice] = useState('');
  return (
    <>
      <PageHeader title="Course offerings" />
      {notice && <Alert kind="success">{notice}</Alert>}
      <CreateOffering onCreated={(message, termId) => {
        setNotice(message);
        setManagementTerm(termId);
        setManagementVersion((value) => value + 1);
      }} />
      <OfferingManagement key={managementVersion} initialTermId={managementTerm} />
    </>
  );
}
