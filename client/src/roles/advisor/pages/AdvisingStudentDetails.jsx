import { Link, useParams } from 'react-router-dom';
import { PageHeader, EmptyState } from '../../../ui';

// Req 53 - Advisor
export default function AdvisingStudentDetails() {
  const { studentId } = useParams();
  return (
    <>
      <PageHeader
        title="Advising student"
        actions={<Link className="btn btn-primary" to={`/advisor/students/${encodeURIComponent(studentId)}/schedule`}>View current schedule</Link>}
      />
      <EmptyState>Not built yet.</EmptyState>
    </>
  );
}
