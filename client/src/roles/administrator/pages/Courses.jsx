import { useEffect, useState } from 'react';
import { PageHeader, Card, Button, Field, Table, Alert, Badge } from '../../../ui';
import api from '../../../api';

// Req 18, 19, 20 - Administrator (Member 7)
const EMPTY = {
  code: '', name: '', creditHours: '',
  lectureHours: '0', tutorialHours: '0', labHours: '0',
  type: 'core', faculty: 'MET', majors: 'CS,DMET',
  recommendedSemester: '', offeringSeason: 'Winter', prerequisites: '',
};

const ROW = { alignItems: 'flex-start' };
const SECTION = { fontSize: '1rem', margin: '0 0 var(--space-2)' };
const commaList = (value) => value.split(',').map((item) => item.trim()).filter(Boolean);
const displayList = (items) => (items?.length ? items.join(', ') : '—');
const courseLabel = (course) => `${course.code} — ${course.name}`;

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
  const [notice, setNotice] = useState('');

  // editing: null = closed, 'new' = creating, otherwise the course being updated.
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [fieldErrors, setFieldErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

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

  const openForm = (course) => {
    setNotice('');
    setFieldErrors({});
    setFormError('');
    setForm(course === 'new' ? { ...EMPTY } : formFromCourse(course));
    setEditing(course);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const closeForm = () => setEditing(null);

  const onChange = (event) => {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
    setFieldErrors((errors) => ({ ...errors, [name]: undefined }));
  };

  const onSubmit = async (event) => {
    event.preventDefault();
    setSaving(true);
    setFormError('');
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
      setNotice(`${courseLabel(data)} was ${isNew ? 'created' : 'updated'}.`);
      setEditing(null);
      await loadCourses();
    } catch (err) {
      setFieldErrors(err.response?.data?.errors || {});
      setFormError(err.response?.data?.message || 'Could not save the course');
    } finally {
      setSaving(false);
    }
  };

  const field = (name, label, type = 'text', hint, required = false, extra = {}) => (
    <Field name={name} label={label} type={type} value={form[name]} onChange={onChange}
           error={fieldErrors[name]} hint={hint} required={required} {...extra} />
  );

  const columns = [
    {
      key: 'course', header: 'Course',
      render: (course) => <><strong>{course.code}</strong><br />{course.name}</>,
    },
    {
      key: 'classification', header: 'Classification',
      render: (course) => <><Badge>{course.type}</Badge><br />{course.faculty} · {displayList(course.majors)}</>,
    },
    {
      key: 'hours', header: 'Hours',
      render: (course) => (
        <>{course.creditHours} credits<br />L {course.lectureHours} · T {course.tutorialHours} · Lab {course.labHours}</>
      ),
    },
    {
      key: 'schedule', header: 'Recommended',
      render: (course) => (
        <>Semester {course.recommendedSemester ?? '—'}<br />{displayList(course.offeringSeason)}</>
      ),
    },
    { key: 'prerequisites', header: 'Prerequisites', render: (course) => displayList(course.prerequisites) },
    {
      key: 'actions', header: '',
      render: (course) => (
        <Button variant="secondary" onClick={() => openForm(course)} disabled={saving}
                aria-label={`Edit ${courseLabel(course)}`}>Edit</Button>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Course catalogue"
        subtitle="Create courses, review the curriculum, and keep course information up to date."
        actions={!editing && <Button onClick={() => openForm('new')}>New course</Button>}
      />

      {notice && <Alert kind="success">{notice}</Alert>}

      {editing && (
        <Card title={editing === 'new' ? 'Create course' : `Update ${courseLabel(editing)}`}>
          <form onSubmit={onSubmit} noValidate>
            {formError && <Alert kind="error">{formError}</Alert>}

            <h3 style={SECTION}>Course identity</h3>
            <div className="toolbar" style={ROW}>
              {field('code', 'Course code', 'text', 'Example: CSEN 704', true)}
              {field('name', 'Course name', 'text', undefined, true)}
              {field('faculty', 'Faculty', 'text', undefined, true)}
              <Field as="select" name="type" label="Course type" value={form.type}
                     onChange={onChange} error={fieldErrors.type} required>
                <option value="core">Core</option>
                <option value="elective">Elective</option>
                <option value="huma">HUMA</option>
              </Field>
            </div>

            <h3 style={SECTION}>Hours</h3>
            <div className="toolbar" style={ROW}>
              {field('creditHours', 'Credit hours', 'number', undefined, true, { min: '0', step: '0.5' })}
              {field('lectureHours', 'Lecture hours', 'number', undefined, false, { min: '0', step: '0.5' })}
              {field('tutorialHours', 'Tutorial hours', 'number', undefined, false, { min: '0', step: '0.5' })}
              {field('labHours', 'Lab hours', 'number', undefined, false, { min: '0', step: '0.5' })}
            </div>

            <h3 style={SECTION}>Curriculum placement</h3>
            <div className="toolbar" style={ROW}>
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
            </div>

            {field('prerequisites', 'Prerequisites', 'text', 'Comma-separated course codes, e.g. CSEN 202, CSEN 301')}

            <div className="toolbar">
              <Button type="submit" disabled={saving}>
                {saving ? 'Saving…' : editing === 'new' ? 'Create course' : 'Save changes'}
              </Button>
              <Button variant="secondary" onClick={closeForm} disabled={saving}>Cancel</Button>
            </div>
          </form>
        </Card>
      )}

      {loadError && <Alert kind="error">{loadError}</Alert>}
      {loading ? (
        <Alert>Loading course catalogue…</Alert>
      ) : (
        <Table columns={columns} rows={courses}
               empty="No courses yet. Use “New course” to create the first one." />
      )}
    </>
  );
}
