import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Alert, Badge, Button, Card, Field, PageHeader, Table } from '../../../ui';
import api from '../../../api';

const emptyFilters = {
  advisor: '',
  major: '',
  advisingReason: '',
  scheduleStatus: '',
  pendingRequestType: '',
};

const emptyFilterOptions = {
  advisors: [],
  majors: [],
  advisingReasons: [],
  scheduleStatuses: [],
  pendingRequestTypes: [],
};

const DETAILS_PATH = '/advisor/students';

function displayValue(value, fallback = 'Not provided') {
  return value || fallback;
}

function formatDate(value) {
  if (!value) return 'Not available';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Not available';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

// The student's name opens their advising details page. The whole row is clickable too (see onRowClick below).
const columns = [
  {
    key: 'fullName',
    header: 'Student',
    render: (student) => (
      <>
        <Link
          to={`${DETAILS_PATH}/${student._id}`}
          onClick={(event) => event.stopPropagation()}
          aria-label={`View advising details for ${student.fullName}`}
        >
          <strong>{student.fullName}</strong>
        </Link>
        <br />
        {student.email}
      </>
    ),
  },
  { key: 'studentId', header: 'Student ID', render: (student) => <span className="nowrap">{displayValue(student.studentId)}</span> },
  { key: 'studentType', header: 'Student type', render: (student) => displayValue(student.studentType) },
  {
    key: 'advisor',
    header: 'Assigned advisor',
    render: (student) => displayValue(student.advisor?.fullName, 'Unassigned'),
  },
  { key: 'major', header: 'Major', render: (student) => displayValue(student.major) },
  { key: 'advisingReason', header: 'Advising reason', render: (student) => displayValue(student.advisingReason) },
  { key: 'scheduleStatus', header: 'Schedule status', render: (student) => displayValue(student.scheduleStatus) },
  { key: 'pendingRequestType', header: 'Pending request type', render: (student) => displayValue(student.pendingRequestType, 'None') },
  {
    key: 'workflowStatus',
    header: 'Workflow status',
    render: (student) => <Badge>{displayValue(student.workflowStatus)}</Badge>,
  },
  { key: 'blockingStep', header: 'Blocking step', render: (student) => displayValue(student.blockingStep, 'None') },
  { key: 'updatedAt', header: 'Last updated', render: (student) => <span className="nowrap">{formatDate(student.updatedAt)}</span> },
];

export default function AdvisingStudentList() {
  const navigate = useNavigate();
  const [draftSearch, setDraftSearch] = useState('');
  const [search, setSearch] = useState('');
  // ?advisor=mine (the home page shortcut) opens the list on "My assigned students".
  const [searchParams] = useSearchParams();
  const initialFilters = searchParams.get('advisor') === 'mine' ? { ...emptyFilters, advisor: 'mine' } : emptyFilters;
  const [draftFilters, setDraftFilters] = useState(initialFilters);
  const [filters, setFilters] = useState(initialFilters);
  const [students, setStudents] = useState([]);
  const [filterOptions, setFilterOptions] = useState(emptyFilterOptions);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const params = Object.fromEntries(
      Object.entries(filters).filter(([, value]) => value.trim())
    );
    if (search) params.search = search;

    setLoading(true);
    setError('');
    api.get('/advisor-students', { params })
      .then(({ data }) => {
        if (!active) return;
        setStudents(data.students || []);
        setFilterOptions({ ...emptyFilterOptions, ...data.filterOptions });
      })
      .catch((requestError) => {
        if (active) setError(requestError.response?.data?.message || 'Could not load advising students.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [filters, search]);

  const updateDraftFilter = (event) => {
    const { name, value } = event.target;
    setDraftFilters((current) => ({ ...current, [name]: value }));
  };

  const applySearch = (event) => {
    event.preventDefault();
    setSearch(draftSearch.trim());
  };

  const applyFilters = (event) => {
    event.preventDefault();
    setFilters({ ...draftFilters });
  };

  const clearFilters = () => {
    setDraftFilters({ ...emptyFilters });
    setFilters({ ...emptyFilters });
  };

  const clearSearch = () => {
    setDraftSearch('');
    setSearch('');
  };

  return (
    <>
      <PageHeader title="All students" subtitle="Search and review every student account in the database." />
      <div className="advisor-student-controls">
        <Card title="Search students">
          <form onSubmit={applySearch}>
            <Field
              label="Search by student details"
              name="searchStudents"
              value={draftSearch}
              onChange={(event) => setDraftSearch(event.target.value)}
              placeholder="Name, ID, or email; e.g. Karim, 61-20007"
              hint="Use any order. Separate multiple details with commas; every detail must match. Search includes normal and advising students assigned to every advisor. Student IDs use XX-XXXXX format, for example 64-12345."
            />
            <div className="toolbar">
              <Button type="submit">Search</Button>
              <Button variant="secondary" onClick={clearSearch}>Clear search</Button>
            </div>
          </form>
        </Card>
        <Card title="Filters">
          <form onSubmit={applyFilters}>
            <div className="advisor-student-filter-fields">
              <Field label="Advisor" as="select" name="advisor" value={draftFilters.advisor} onChange={updateDraftFilter}>
                <option value="">All advisors</option>
                <option value="mine">My assigned advising students</option>
                {filterOptions.advisors.map((advisor) => (
                  <option key={advisor._id} value={advisor._id}>{advisor.fullName}</option>
                ))}
              </Field>
              <Field label="Major" as="select" name="major" value={draftFilters.major} onChange={updateDraftFilter}>
                <option value="">All majors</option>
                {filterOptions.majors.map((major) => <option key={major} value={major}>{major}</option>)}
              </Field>
              <Field label="Advising reason" as="select" name="advisingReason" value={draftFilters.advisingReason} onChange={updateDraftFilter}>
                <option value="">All reasons</option>
                {filterOptions.advisingReasons.map((reason) => <option key={reason} value={reason}>{reason}</option>)}
              </Field>
              <Field label="Schedule status" as="select" name="scheduleStatus" value={draftFilters.scheduleStatus} onChange={updateDraftFilter}>
                <option value="">All statuses</option>
                {filterOptions.scheduleStatuses.map((status) => <option key={status} value={status}>{status}</option>)}
              </Field>
              <Field label="Pending request type" as="select" name="pendingRequestType" value={draftFilters.pendingRequestType} onChange={updateDraftFilter}>
                <option value="">All request types</option>
                {filterOptions.pendingRequestTypes.map((type) => <option key={type} value={type}>{type}</option>)}
              </Field>
            </div>
            <div className="toolbar">
              <Button type="submit">Apply filters</Button>
              <Button variant="secondary" onClick={clearFilters}>Clear filters</Button>
            </div>
          </form>
        </Card>
      </div>
      <Card title={`Students (${students.length})`}>
        {error && <Alert kind="error">{error}</Alert>}
        {loading
          ? <Alert>Loading students...</Alert>
          : !error && (
            <Table
              columns={columns}
              rows={students}
              onRowClick={(student) => navigate(`${DETAILS_PATH}/${student._id}`)}
              empty="No students match these filters."
            />
          )}
      </Card>
    </>
  );
}