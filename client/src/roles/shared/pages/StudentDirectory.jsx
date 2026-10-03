import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { PageHeader, Field, Button, Table, Alert, Badge } from '../../../ui';
import api from '../../../api';
import { useAuth } from '../../../context/AuthContext';
import { ROLE_PATHS } from '../../roleConfig';

// Req 6 - list of all GUC students (Normal and Advising) with their workflow status
// Req 7 - search by student ID, full name or GUC email (separate several terms with commas)
// Req 8 - filter by student type, advisor, major, semester, academic standing, workflow status,
//         blocking step and account status
// Req 9 - click a student to open the details page
// Used by the Coordinator and the Administrator. Data: GET /api/students

const EMPTY_FILTERS = {
  search: '', studentType: '', advisor: '', major: '', currentSemester: '',
  academicStanding: '', workflowStatus: '', blockingStep: '', accountStatus: '',
};

// Each dropdown reads its choices from filterOptions, which the server builds from the real data.
const SELECTS = [
  { key: 'studentType', label: 'Student type', choices: (o) => o.studentTypes },
  { key: 'advisor', label: 'Assigned advisor', choices: (o) => (o.advisors || []).map((a) => ({ value: a._id, label: a.fullName })) },
  { key: 'major', label: 'Major', choices: (o) => o.majors },
  { key: 'currentSemester', label: 'Current semester', choices: (o) => o.currentSemesters },
  { key: 'academicStanding', label: 'Academic standing', choices: (o) => o.academicStandings },
  { key: 'workflowStatus', label: 'Workflow status', choices: (o) => o.workflowStatuses },
  { key: 'blockingStep', label: 'Blocking step', choices: (o) => o.blockingSteps },
  { key: 'accountStatus', label: 'Account status', choices: (o) => o.accountStatuses },
];

const asChoice = (c) => (typeof c === 'object' ? c : { value: String(c), label: String(c) });
const show = (value) => (value === undefined || value === null || value === '' ? '—' : value);

export default function StudentDirectory() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const base = ROLE_PATHS[user.role];

  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [students, setStudents] = useState([]);
  const [options, setOptions] = useState({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Reload whenever the search or a filter changes (the short delay waits for the typing to pause).
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const timer = setTimeout(() => {
      const params = Object.fromEntries(Object.entries(filters).filter(([, value]) => value.trim()));
      api.get('/students', { params })
        .then(({ data }) => {
          if (cancelled) return;
          setStudents(data.students);
          setOptions(data.filterOptions || {});
          setError('');
        })
        .catch((err) => {
          if (!cancelled) setError(err.response?.data?.message || 'Could not load the students');
        })
        .finally(() => { if (!cancelled) setLoading(false); });
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [filters]);

  const setFilter = (key) => (e) => setFilters((current) => ({ ...current, [key]: e.target.value }));
  const hasFilters = Object.values(filters).some((value) => value.trim());
  const open = (student) => navigate(`${base}/students/${student._id}`);

  const columns = [
    {
      key: 'fullName', header: 'Full name',
      render: (s) => (
        <>
          <Link to={`${base}/students/${s._id}`} onClick={(e) => e.stopPropagation()}>{s.fullName}</Link>
          {s.isActive === false && <> <Badge tone="danger">Inactive</Badge></>}
        </>
      ),
    },
    { key: 'email', header: 'GUC email' },
    { key: 'studentId', header: 'Student ID', render: (s) => show(s.studentId) },
    { key: 'role', header: 'Student type', render: (s) => <Badge>{s.role}</Badge> },
    { key: 'major', header: 'Major', render: (s) => show(s.major) },
    { key: 'currentSemester', header: 'Semester', render: (s) => show(s.currentSemester) },
    { key: 'advisor', header: 'Advisor', render: (s) => (s.advisor ? s.advisor.fullName : '—') },
    { key: 'workflowStatus', header: 'Workflow status', render: (s) => show(s.workflowStatus) },
    { key: 'blockingStep', header: 'Blocking step', render: (s) => show(s.blockingStep) },
    { key: 'updatedAt', header: 'Last update', render: (s) => (s.updatedAt ? new Date(s.updatedAt).toLocaleString() : '—') },
  ];

  return (
    <>
      <PageHeader title="Students" subtitle="All GUC students and their scheduling status. Select a student to see their details." />

      {error && <Alert kind="error">{error}</Alert>}

      <div className="toolbar">
        <Field name="search" label="Search" type="search" value={filters.search} onChange={setFilter('search')}
               placeholder="Student ID, name or GUC email" autoComplete="off"
               hint="Separate several terms with commas" style={{ width: '22rem', maxWidth: '100%' }} />
        {SELECTS.map(({ key, label, choices }) => (
          <Field key={key} as="select" name={key} label={label} value={filters[key]} onChange={setFilter(key)}>
            <option value="">All</option>
            {(choices(options) || []).map(asChoice).map((c) => (
              <option key={c.value} value={c.value}>{c.label}</option>
            ))}
          </Field>
        ))}
        <Button variant="secondary" onClick={() => setFilters(EMPTY_FILTERS)} disabled={!hasFilters}>
          Clear filters
        </Button>
      </div>

      <p aria-live="polite" style={{ color: 'var(--color-muted)' }}>
        {loading ? 'Loading students…' : `${students.length} student${students.length === 1 ? '' : 's'} found`}
      </p>

      <Table columns={columns} rows={students} onRowClick={open}
             empty={loading ? 'Loading students…' : 'No students match your search or filters.'} />
    </>
  );
}