import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { PageHeader, Card, Button, Field, Table, Alert, Badge, ConfirmDialog, EmptyState, ExpandableSearch, FilterPanel, PageLoader } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import { useToast } from '../../../feedback/ToastContext';
import CourseImport from './CourseImport';

// Req 18, 19, 20, 21 - Administrator (create/edit by Member 7; CSV import and delete added)
const EMPTY = {
  code: '', name: '', creditHours: '',
  lectureHours: '0', tutorialHours: '0', labHours: '0',
  type: 'core', faculty: 'MET', majors: 'CS,DMET',
  recommendedSemester: '', offeringSeason: 'Winter', prerequisites: '',
};

const TYPE_LABELS = { core: 'Core', elective: 'Elective', huma: 'HUMA' };
const NO_FILTERS = { type: '', major: '' };

const commaList = (value) => value.split(',').map((item) => item.trim()).filter(Boolean);
const displayList = (items) => (items?.length ? items.join(', ') : '—');
const courseLabel = (course) => `${course.code} — ${course.name}`;

// The semesters a course is recommended in, per major when the majors differ.
const semestersOf = (course) => {
  const byMajor = course.recommendedSemesterByMajor;
  if (!byMajor) return course.recommendedSemester == null ? [] : [{ major: null, semester: course.recommendedSemester }];
  return Object.entries(byMajor).filter(([, semester]) => semester != null).map(([major, semester]) => ({ major, semester }));
};
const uniqueSemesters = (course) => [...new Set(semestersOf(course).map((e) => e.semester))];
// The heading already names the semester, so a row only spells it out when its majors take it in different ones.
const majorSplit = (course) => (uniqueSemesters(course).length > 1
  ? semestersOf(course).map((e) => `${e.major} ${e.semester}`).join(', ') : null);

const formFromCourse = (course) => ({
  code: course.code || '',
  name: course.name || '',
  creditHours: String(course.creditHours ?? ''),
  lectureHours: String(course.lectureHours ?? 0),
  tutorialHours: String(course.tutorialHours ?? 0),
  labHours: String(course.labHours ?? 0),
  type: course.type || 'core',
  faculty: course.faculty || 'MET',
  majors: (course.majors || []).join(','),
  recommendedSemester: course.recommendedSemester == null ? '' : String(course.recommendedSemester),
  offeringSeason: (course.offeringSeason || []).join(','),
  prerequisites: (course.prerequisites || []).join(','),
});

export default function Courses() {
  const [courses, setCourses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const toast = useToast();

  // editing: null = closed, 'new' = creating, otherwise the course being updated.
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [fieldErrors, setFieldErrors] = useState({});
  const [saving, setSaving] = useState(false);

  // CSV import and delete
  // The old /courses/import URL redirects here with the import panel open.
  const location = useLocation();
  const [importing, setImporting] = useState(Boolean(location.state?.openImport));
  const [deletingId, setDeletingId] = useState(null);
  const [pendingDelete, setPendingDelete] = useState(null); // course waiting for confirmation in the dialog

  const loadCourses = async () => {
    setLoadError('');
    try {
      const { data } = await api.get('/courses');
      setCourses(data);
    } catch (err) {
      setLoadError(err.response?.data?.message || 'Could not load the course catalogue');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadCourses(); }, []);

  const existingCodes = useMemo(() => new Set(courses.map((c) => c.code)), [courses]);

  // Search and filters
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState(NO_FILTERS);
  const setFilter = (key) => (event) => setFilters((current) => ({ ...current, [key]: event.target.value }));
  const activeFilters = Object.values(filters).filter(Boolean).length;
  const [semesterChoice, setSemesterChoice] = useState(''); // '' = the first semester; 'none' = no recommended semester
  // Most courses belong to one faculty, so the table names a faculty only when it differs.
  const mainFaculty = useMemo(() => {
    const counts = new Map();
    for (const c of courses) counts.set(c.faculty, (counts.get(c.faculty) || 0) + 1);
    return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
  }, [courses]);
  const query = search.trim().toLowerCase();
  const visible = courses.filter((c) => {
    if (filters.type && c.type !== filters.type) return false;
    if (filters.major && !(c.majors || []).includes(filters.major)) return false;
    return !query || [c.code, c.name, ...(c.prerequisites || [])].some((text) => text?.toLowerCase().includes(query));
  });
  // One semester at a time, chosen from the Semester list (every recommended semester, in order;
  // courses without one come last). Search and filters narrow the rows of the chosen semester.
  const bySemester = [...new Set(courses.flatMap((c) => (uniqueSemesters(c).length ? uniqueSemesters(c) : [null])))]
    .sort((a, b) => (a ?? Infinity) - (b ?? Infinity))
    .map((semester) => ({
      semester,
      value: semester ? String(semester) : 'none',
      title: semester ? `Semester ${semester}` : 'No recommended semester',
      rows: visible.filter((c) => (semester ? uniqueSemesters(c).includes(semester) : !uniqueSemesters(c).length))
        .sort((a, b) => a.code.localeCompare(b.code)),
    }));
  const shown = bySemester.find((group) => group.value === semesterChoice) || bySemester[0];

  // A course can be listed under two semesters, so remember which row opened the form and return focus there.
  const openFrom = useRef(null);
  const returnFocusTo = useRef(null);
  useEffect(() => {
    if (editing || !returnFocusTo.current) return;
    const { label, semester } = returnFocusTo.current;
    document.querySelector(`[data-semester="${semester ?? ''}"] tr[aria-label="${CSS.escape(`Edit ${label}`)}"]`)?.focus();
    returnFocusTo.current = null;
  }, [editing]);

  const openForm = (course, semester) => {
    setImporting(false);
    setFieldErrors({});
    setForm(course === 'new' ? { ...EMPTY } : formFromCourse(course));
    openFrom.current = course === 'new' ? null : { label: courseLabel(course), semester };
    setEditing(course);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const closeForm = () => {
    returnFocusTo.current = openFrom.current;
    setEditing(null);
  };
  const closeDeleteDialog = useCallback(() => setPendingDelete(null), []);

  const openImport = () => {
    setImporting(true);
  };

  const onChange = (event) => {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setFieldErrors((errors) => ({ ...errors, [name]: undefined }));
  };

  const onSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setFieldErrors({});

    const body = {
      ...form,
      recommendedSemester: form.recommendedSemester || null,
      majors: commaList(form.majors),
      offeringSeason: commaList(form.offeringSeason),
      prerequisites: commaList(form.prerequisites),
    };

    try {
      const isNew = editing === 'new';
      const { data } = isNew
        ? await api.post('/courses', body)
        : await api.put(`/courses/${editing._id}`, body);
      toast.success(`Course '${courseLabel(data)}' ${isNew ? 'created' : 'updated'}`);
      closeForm();
      await loadCourses();
    } catch (err) {
      setFieldErrors(err.response?.data?.errors || {});
      toast.error(getErrorMessage(err, 'Could not save the course'));
    } finally {
      setSaving(false);
    }
  };

  // Called by the CSV panel. Throws an Error with a readable message so the panel can show it.
  const handleImport = async (csv) => {
    try {
      const { data } = await api.post('/courses/import', { csv });
      await loadCourses();
      setImporting(false);
      toast.success(`Courses imported: ${data.created} created, ${data.updated} updated`);
    } catch (err) {
      const message = getErrorMessage(err, 'Could not import the courses. Nothing was saved.');
      toast.error(message);
      throw new Error(message);
    }
  };

  const handleDelete = async () => {
    const course = pendingDelete;
    setDeletingId(course._id);
    try {
      await api.delete(`/courses/${course._id}`);
      setEditing(null);
      await loadCourses();
      toast.success(`Course '${course.code}' deleted`);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not delete the course'));
    } finally {
      setDeletingId(null);
      setPendingDelete(null);
    }
  };

  const field = (name, label, type = 'text', hint, required = false, extra = {}) => (
    <Field name={name} label={label} type={type} value={form[name]} onChange={onChange}
           error={fieldErrors[name]} hint={hint} required={required} {...extra} />
  );

  // One line per course: the code leads, the way a course handbook lists it.
  const columns = [
    { key: 'code', header: 'Code', render: (course) => <strong className="course-code">{course.code}</strong> },
    { key: 'name', header: 'Course' },
    { key: 'type', header: 'Type', render: (course) => <Badge>{TYPE_LABELS[course.type] || course.type}</Badge> },
    {
      key: 'majors', header: 'Majors',
      render: (course) => (course.faculty && course.faculty !== mainFaculty ? `${course.faculty} · ` : '') + displayList(course.majors),
    },
    { key: 'creditHours', header: 'Credit hours', align: 'end' },
    {
      key: 'offered', header: 'Offered',
      render: (course) => [course.offeringSeason?.length ? course.offeringSeason.join(', ') : null, majorSplit(course)]
        .filter(Boolean).join(' · ') || '—',
    },
    {
      key: 'prerequisites', header: 'Prerequisites',
      render: (course) => (course.prerequisites?.length
        ? course.prerequisites.map((code, index) => <span key={code}>{index > 0 && ', '}<span className="course-code">{code}</span></span>)
        : '—'),
    },
  ];

  return (
    <>
      <PageHeader
        title="Course catalogue"
        subtitle="Every course's hours, majors, semester and prerequisites"
        actions={!editing && !importing && (
          <>
            <Button variant="secondary" onClick={openImport}>Import from CSV</Button>
            <Button onClick={() => openForm('new')}>New course</Button>
          </>
        )}
      />


      {importing && (
        <CourseImport
          existingCodes={existingCodes}
          onImport={handleImport}
          onClose={() => setImporting(false)}
        />
      )}

      {editing && (
        <Card title={editing === 'new' ? 'Create course' : `Update ${courseLabel(editing)}`}>
          <form onSubmit={onSubmit} noValidate>

            {/* One grid per section, so the fields of every section line up in the same columns. */}
            <h3 className="section-title">Course identity</h3>
            <div className="form-grid course-form-grid">
              {field('code', 'Course code', 'text', 'Example: CSEN 704', true, { autoFocus: true })}
              <div className="course-form-wide">{field('name', 'Course name', 'text', undefined, true)}</div>
              <Field as="select" name="type" label="Course type" value={form.type}
                     onChange={onChange} error={fieldErrors.type} required>
                <option value="core">Core</option>
                <option value="elective">Elective</option>
                <option value="huma">HUMA</option>
              </Field>
            </div>

            <h3 className="section-title">Hours</h3>
            <div className="form-grid course-form-grid">
              {field('creditHours', 'Credit hours', 'number', undefined, true, { min: '0', step: '0.5' })}
              {field('lectureHours', 'Lecture hours', 'number', undefined, false, { min: '0', step: '0.5' })}
              {field('tutorialHours', 'Tutorial hours', 'number', undefined, false, { min: '0', step: '0.5' })}
              {field('labHours', 'Lab hours', 'number', undefined, false, { min: '0', step: '0.5' })}
            </div>

            <h3 className="section-title">Curriculum placement</h3>
            <div className="form-grid course-form-grid">
              {field('faculty', 'Faculty', 'text', undefined, true)}
              <Field as="select" name="majors" label="Majors" value={form.majors}
                     onChange={onChange} error={fieldErrors.majors}>
                <option value="">Not specified</option>
                <option value="CS">CS</option>
                <option value="DMET">DMET</option>
                <option value="CS,DMET">CS and DMET</option>
              </Field>
              {field('recommendedSemester', 'Recommended semester', 'number', 'Optional; semesters 1–10', false,
                { min: '1', max: '10', step: '1' })}
              {field('offeringSeason', 'Offering seasons', 'text', 'Comma-separated: Winter, Spring, Summer')}
              <div className="course-form-wide">
                {field('prerequisites', 'Prerequisites', 'text', 'Comma-separated course codes, e.g. CSEN 202, CSEN 301')}
              </div>
            </div>

            <div className="toolbar is-flush course-form-actions">
              <Button loading={saving} type="submit" disabled={saving || Boolean(deletingId)}>
                {saving ? 'Saving…' : editing === 'new' ? 'Create course' : 'Save changes'}
              </Button>
              <Button variant="danger" onClick={closeForm} disabled={saving || Boolean(deletingId)}>Cancel</Button>
              {editing !== 'new' && (
                <div className="course-form-delete">
                  <Button loading={Boolean(deletingId)} variant="danger" onClick={() => setPendingDelete(editing)}
                          disabled={saving || Boolean(deletingId)} aria-label={`Delete ${courseLabel(editing)}`}>
                    {deletingId ? 'Deleting…' : 'Delete'}
                  </Button>
                </div>
              )}
            </div>
          </form>
        </Card>
      )}

      {loadError && <Alert kind="error">{loadError}</Alert>}
      {loading ? (
        <PageLoader>Loading course catalogue…</PageLoader>
      ) : (loadError && !courses.length) || editing ? null : !courses.length ? (
        <EmptyState>No courses yet. Use “New course” to create the first one, or import a CSV file.</EmptyState>
      ) : (
        <>
          <div className="toolbar course-controls">
            <Field as="select" name="course-semester-view" label="Semester" value={shown.value}
                   onChange={(e) => setSemesterChoice(e.target.value)}>
              {bySemester.map(({ value, title, rows }) => (
                <option key={value} value={value}>{title} ({rows.length})</option>
              ))}
            </Field>
            <ExpandableSearch label="Search" name="course-search" value={search} onChange={(e) => setSearch(e.target.value)}
                              onClear={() => setSearch('')} placeholder="Course code, name or prerequisite" autoComplete="off" />
            <FilterPanel activeCount={activeFilters}>
              <div className="toolbar">
                <Field as="select" name="course-type" label="Type" value={filters.type} onChange={setFilter('type')}>
                  <option value="">All</option>
                  {Object.entries(TYPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </Field>
                <Field as="select" name="course-major" label="Major" value={filters.major} onChange={setFilter('major')}>
                  <option value="">All</option>
                  <option value="CS">CS</option>
                  <option value="DMET">DMET</option>
                </Field>
              </div>
              <div className="toolbar is-flush">
                <Button variant="danger" onClick={() => setFilters(NO_FILTERS)} disabled={!activeFilters}>Clear filters</Button>
              </div>
            </FilterPanel>
          </div>

          <p className="result-count" aria-live="polite">
            <strong>
              {visible.length === courses.length ? '' : `${visible.length} of `}{courses.length} course{courses.length === 1 ? '' : 's'}
            </strong>
          </p>
          <section key={shown.value} className="course-semester" data-semester={shown.semester ?? ''} aria-label={shown.title}>
            <h2 className="section-title">
              {shown.title} <span className="text-muted">· {shown.rows.length} course{shown.rows.length === 1 ? '' : 's'}</span>
            </h2>
            {shown.rows.length
              ? <Table label={`${shown.title} courses`} columns={columns} rows={shown.rows} rowKey={(c) => c._id} tableClassName="courses-table"
                       onRowClick={(course) => openForm(course, shown.semester)} rowLabel={(course) => `Edit ${courseLabel(course)}`} />
              : <EmptyState>No courses in this semester match the search and filters.</EmptyState>}
          </section>
        </>
      )}

      <ConfirmDialog
        open={Boolean(pendingDelete)}
        title="Delete course?"
        message={pendingDelete && `Delete ${courseLabel(pendingDelete)}? This cannot be undone.`}
        confirmLabel="Delete"
        busyLabel="Deleting…"
        busy={Boolean(deletingId)}
        onConfirm={handleDelete}
        onCancel={closeDeleteDialog}
      />
    </>
  );
}
