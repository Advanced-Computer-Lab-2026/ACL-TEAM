import { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PageHeader, Card, Button, Field, Table, Alert, Badge, FilterPanel, EditButton, PageLoader } from '../../../ui';
import api from '../../../api';
import { useToast } from '../../../feedback/ToastContext';
import TemplateForm from '../components/TemplateForm';

// Req 28, 29, 30 - Coordinator
// Req 28 (create) and Req 29 (update) are built here. The open form is kept in the
// URL (?template=new or ?template=<id>) so a reload reopens it with the saved data.
const termLabel = (t) => (t ? `${t.name} ${t.academicYear}` : '');

export default function ScheduleTemplates() {
  const [params, setParams] = useSearchParams();
  const open = params.get('template');

  const [terms, setTerms] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [filters, setFilters] = useState({ term: '', major: '', status: '' });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const toast = useToast();

  const [editing, setEditing] = useState(null);
  const [editError, setEditError] = useState('');

  const loadTemplates = useCallback(async () => {
    setLoading(true);
    setLoadError('');
    try {
      const query = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
      const { data } = await api.get('/standard-schedule-groups/templates', { params: query });
      setTemplates(data.templates);
    } catch (err) {
      setLoadError(err.response?.data?.message || 'Could not load schedule templates');
    } finally {
      setLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    api.get('/terms')
      .then(({ data }) => setTerms(data))
      .catch(() => setLoadError('Could not load academic terms'));
  }, []);

  useEffect(() => { loadTemplates(); }, [loadTemplates]);

  // Load the template being edited straight from the server
  useEffect(() => {
    setEditing(null);
    setEditError('');
    if (!open || open === 'new') return;
    api.get(`/standard-schedule-groups/templates/${open}`)
      .then(({ data }) => setEditing(data.template))
      .catch((err) => setEditError(err.response?.data?.message || 'Could not load the schedule template'));
  }, [open]);

  const openForm = (id) => {
    setParams(id ? { template: id } : {});
  };

  const saved = (template, message) => {
    toast.success(message);
    setParams({});
    loadTemplates();
  };

  const columns = [
    { key: 'name', header: 'Template', render: (t) => <strong>{t.name}</strong> },
    { key: 'term', header: 'Term', render: (t) => termLabel(t.term) },
    { key: 'major', header: 'Major' },
    { key: 'semester', header: 'Semester' },
    { key: 'groupNumber', header: 'Group', render: (t) => t.groupNumber ?? '—' },
    { key: 'courses', header: 'Courses', render: (t) => t.courseCodes.join(', ') || '—' },
    {
      key: 'status',
      header: 'Status',
      render: (t) => <Badge tone={t.status === 'Published' ? 'success' : 'warning'}>{t.status}</Badge>,
    },
    {
      key: 'edit', header: '',
      render: (t) => (
        <EditButton aria-label={`Edit ${t.name}`} onClick={(event) => { event.stopPropagation(); openForm(t._id); }} />
      ),
    },
  ];

  if (open) {
    return (
      <>
        <PageHeader
          title="Schedule templates"
          subtitle="Standard schedules for normal students by major, semester and study group"
          actions={<Button variant="secondary" onClick={() => openForm(null)}>Back to templates</Button>}
        />
        {editError && <Alert kind="error">{editError}</Alert>}
        {open !== 'new' && !editing && !editError && <PageLoader>Loading template…</PageLoader>}
        {terms.length === 0 && !loadError && <Alert>Loading academic terms…</Alert>}
        {terms.length > 0 && (open === 'new' || editing) && (
          <TemplateForm
            key={editing?._id || 'new'}
            template={open === 'new' ? null : editing}
            terms={terms}
            onSaved={saved}
            onCancel={() => openForm(null)}
          />
        )}
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Schedule templates"
        subtitle="Standard schedules for normal students by major, semester and study group"
        actions={<Button onClick={() => openForm('new')} disabled={!terms.length}>New template</Button>}
      />
      {loadError && <Alert kind="error">{loadError}</Alert>}
      <FilterPanel activeCount={Object.values(filters).filter(Boolean).length}>
        <div className="toolbar">
          <Field label="Term" as="select" name="filterTerm" value={filters.term}
                 onChange={(e) => setFilters((f) => ({ ...f, term: e.target.value }))}>
            <option value="">All terms</option>
            {terms.map((t) => <option key={t._id} value={t._id}>{termLabel(t)}</option>)}
          </Field>
          <Field label="Major" as="select" name="filterMajor" value={filters.major}
                 onChange={(e) => setFilters((f) => ({ ...f, major: e.target.value }))}>
            <option value="">All majors</option>
            <option value="CS">CS</option>
            <option value="DMET">DMET</option>
          </Field>
          <Field label="Status" as="select" name="filterStatus" value={filters.status}
                 onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}>
            <option value="">Draft and published</option>
            <option value="Draft">Draft</option>
            <option value="Published">Published</option>
          </Field>
        </div>
      </FilterPanel>
      <Card>
        {loading
          ? (templates.length ? <Alert>Loading templates…</Alert> : <PageLoader>Loading templates…</PageLoader>)
          : loadError && !templates.length ? null : <Table columns={columns} rows={templates} onRowClick={(t) => openForm(t._id)}
                   empty="No schedule templates yet. Create one with “New template”." />}
      </Card>
    </>
  );
}
