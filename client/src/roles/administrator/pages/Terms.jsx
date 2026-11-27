import { useEffect, useState } from 'react';
import { PageHeader, Button, Field, Table, Alert, Badge, EditButton, PageLoader, FormDialog } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { useToast } from '../../../feedback/ToastContext';

// Req 16, 17 - Administrator (Member 6)
const EMPTY = {
  name: 'Winter', academicYear: '',
  termStart: '', termEnd: '', teachingStart: '', teachingEnd: '',
  advisingDeadline: '', swapDeadline: '',
};
const DAY_FIELDS = ['termStart', 'termEnd', 'teachingStart', 'teachingEnd'];
const DEADLINE_FIELDS = ['advisingDeadline', 'swapDeadline'];

// Keep fields in a row lined up when one of them shows a hint or an error

// Term dates are whole days (stored as UTC midnight); deadlines are an exact local date and time.
const toDayInput = (iso) => (iso ? iso.slice(0, 10) : '');
const toDateTimeInput = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};
const formatDay = (iso) =>
  new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const formatDeadline = (iso) =>
  new Date(iso).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

const termLabel = (t) => `${t.name} ${t.academicYear}`;
// Only terms that have not started yet can be edited.
const isUpcoming = (t) => new Date() < new Date(t.termStart);

function termStatus(t) {
  const now = new Date();
  if (now < new Date(t.termStart)) return <Badge>Upcoming</Badge>;
  if (now > new Date(t.termEnd)) return <Badge tone="warning">Ended</Badge>;
  return <Badge tone="success">Current</Badge>;
}

function deadline(iso) {
  const passed = new Date() > new Date(iso);
  return (
    <>
      {formatDeadline(iso)}{' '}
      {passed ? <Badge tone="danger">Passed</Badge> : <Badge tone="success">Open</Badge>}
    </>
  );
}

export default function Terms() {
  const [terms, setTerms] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const toast = useToast();

  // editing: null = form closed, 'new' = creating, otherwise the term being updated
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [fieldErrors, setFieldErrors] = useState({});
  const [saving, setSaving] = useState(false);

  const loadTerms = async () => {
    setLoadError('');
    try {
      const { data } = await api.get('/terms');
      setTerms(data);
    } catch (err) {
      setLoadError(err.response?.data?.message || 'Could not load academic terms');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadTerms(); }, []);

  const openForm = (term) => {
    setFieldErrors({});
    if (term === 'new') {
      setForm(EMPTY);
    } else {
      const values = { name: term.name, academicYear: term.academicYear };
      DAY_FIELDS.forEach((f) => { values[f] = toDayInput(term[f]); });
      DEADLINE_FIELDS.forEach((f) => { values[f] = toDateTimeInput(term[f]); });
      setForm(values);
    }
    setEditing(term);
  };

  const closeForm = () => setEditing(null);

  const onChange = (e) => {
    const { name, value } = e.target;
    setForm((f) => ({ ...f, [name]: value }));
    setFieldErrors((errs) => ({ ...errs, [name]: undefined }));
  };

  const onSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setFieldErrors({});

    const body = { ...form };
    DEADLINE_FIELDS.forEach((f) => { body[f] = form[f] ? new Date(form[f]).toISOString() : ''; });

    try {
      const isNew = editing === 'new';
      const { data } = isNew
        ? await api.post('/terms', body)
        : await api.put(`/terms/${editing._id}`, body);
      toast.success(`Academic term '${termLabel(data)}' ${isNew ? 'created' : 'updated'}`);
      setEditing(null);
      await loadTerms();
    } catch (err) {
      setFieldErrors(err.response?.data?.errors || {});
      toast.error(getErrorMessage(err, 'Could not save the academic term'));
    } finally {
      setSaving(false);
    }
  };

  const field = (name, label, type, hint) => (
    <Field name={name} label={label} type={type} value={form[name]} onChange={onChange}
           error={fieldErrors[name]} hint={hint} required />
  );

  const columns = [
    { key: 'term', header: 'Term', render: (t) => <><strong>{termLabel(t)}</strong> {termStatus(t)}</> },
    { key: 'dates', header: 'Term dates', render: (t) => `${formatDay(t.termStart)} – ${formatDay(t.termEnd)}` },
    { key: 'teaching', header: 'Teaching', render: (t) => `${formatDay(t.teachingStart)} – ${formatDay(t.teachingEnd)}` },
    { key: 'advising', header: 'Advising deadline', render: (t) => deadline(t.advisingDeadline) },
    { key: 'swap', header: 'Swap deadline', render: (t) => deadline(t.swapDeadline) },
    {
      key: 'actions', header: '',
      render: (t) => (
        isUpcoming(t) && <EditButton onClick={() => openForm(t)} aria-label={`Edit ${termLabel(t)}`} />
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Academic terms"
        subtitle="Create terms and set their registration and advising-season dates. Actions are blocked after their deadline."
        actions={<Button onClick={() => openForm('new')}>New term</Button>}
      />

      <FormDialog open={Boolean(editing)} busy={saving} onClose={closeForm}
                  title={editing === 'new' ? 'Create academic term' : editing ? `Update ${termLabel(editing)}` : ''}>
          <form onSubmit={onSubmit} noValidate>

            <div className="toolbar align-start">
              <Field as="select" name="name" label="Season" value={form.name} onChange={onChange}
                     error={fieldErrors.name} required>
                <option value="Winter">Winter</option>
                <option value="Spring">Spring</option>
                <option value="Summer">Summer</option>
              </Field>
              {field('academicYear', 'Academic year', 'text', 'Format: 2026/2027')}
            </div>

            <h3 className="section-title">Term period</h3>
            <div className="toolbar align-start">
              {field('termStart', 'Term start', 'date')}
              {field('termEnd', 'Term end', 'date')}
            </div>

            <h3 className="section-title">Teaching period</h3>
            <div className="toolbar align-start">
              {field('teachingStart', 'Teaching start', 'date', 'Within the term period')}
              {field('teachingEnd', 'Teaching end', 'date', 'Within the term period')}
            </div>

            <h3 className="section-title">Deadlines</h3>
            <div className="toolbar align-start">
              {field('advisingDeadline', 'Advising deadline', 'datetime-local',
                'Advising schedule changes and preferences close after this')}
              {field('swapDeadline', 'Whole-schedule swap deadline', 'datetime-local',
                'Normal students cannot swap schedules after this')}
            </div>

            <div className="toolbar">
              <Button loading={saving} type="submit" disabled={saving}>
                {saving ? 'Saving…' : editing === 'new' ? 'Create term' : 'Save changes'}
              </Button>
              <Button variant="danger" onClick={closeForm} disabled={saving}>Cancel</Button>
            </div>
          </form>
      </FormDialog>

      {loadError && <Alert kind="error">{loadError}</Alert>}
      {loading ? (
        <PageLoader>Loading academic terms…</PageLoader>
      ) : loadError && !terms.length ? null : (
        <Table columns={columns} rows={terms}
               empty="No academic terms yet. Use “New term” to create the first one." />
      )}
    </>
  );
}
