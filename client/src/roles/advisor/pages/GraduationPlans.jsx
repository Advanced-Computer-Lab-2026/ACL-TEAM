import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Alert, Badge, Card, PageHeader, StudentName, Table, PageLoader } from '../../../ui';
import api from '../../../api';
import { planStatusTone } from '../../shared/components/PlanTerms';
import { planNextStep } from '../components/StudentPlanWorkspace';

// Advisor: every assigned student's graduation plan at a glance. Each row opens that student's plan,
// where the Advisor creates it, places the courses and submits it (req 103).

const planPath = (student) => `/advisor/students/${encodeURIComponent(student.id)}/graduation-plan`;

const columns = [
  {
    key: 'student',
    header: 'Student',
    render: ({ student }) => (
      <StudentName to={planPath(student)} ariaLabel={`Open the graduation plan for ${student.fullName}`}>
        <strong>{student.fullName}</strong>
      </StudentName>
    ),
  },
  { key: 'studentId', header: 'Student ID', render: ({ student }) => <span className="nowrap">{student.studentId}</span> },
  {
    key: 'status',
    header: 'Plan status',
    render: ({ plan }) => (plan
      ? <Badge tone={planStatusTone(plan)}>{plan.status || 'Draft'}</Badge>
      : <span className="text-muted">No plan</span>),
  },
  { key: 'courses', header: 'Required courses', align: 'end', render: ({ plan }) => plan?.remainingCourseCount ?? '—' },
  { key: 'hours', header: 'Planned credit hours', align: 'end', render: ({ plan }) => plan?.totalCreditHours ?? '—' },
  { key: 'next', header: 'Next step', render: (entry) => planNextStep(entry) },
];

export default function GraduationPlans() {
  const navigate = useNavigate();
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    setError('');
    try {
      const { data } = await api.get('/graduation-plans/mine');
      setStudents(data.students || []);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Could not load your assigned graduation plans.');
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    refresh().finally(() => setLoading(false));
  }, [refresh]);

  return (
    <>
      <PageHeader
        title="Graduation plans"
        subtitle="Plans you build for the Advising Students assigned to you. Open a student to create or edit their plan."
      />
      <Card title={`Students (${students.length})`}>
        <p className="mt-0 text-muted">Drafts stay private to you. Students, Coordinators and other Advisors see a plan only after you submit it.</p>
        {error && <Alert kind="error">{error}</Alert>}
        {loading
          ? <PageLoader>Loading assigned students…</PageLoader>
          : !error && (
            <Table
              columns={columns}
              rows={students}
              rowKey={(entry) => entry.student.id}
              onRowClick={(entry) => navigate(planPath(entry.student))}
              rowLabel={(entry) => `Open the graduation plan for ${entry.student.fullName}`}
              empty="No Advising Students are currently assigned to your Advisor account."
              className="table-oneline"
            />
          )}
      </Card>
    </>
  );
}
