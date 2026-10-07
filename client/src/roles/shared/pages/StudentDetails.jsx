import { Link, useLocation, useParams } from 'react-router-dom';
import { PageHeader, EmptyState } from '../../../ui';

// Req 9 - Coordinator, Administrator
export default function StudentDetails() {
  const { studentId } = useParams();
  const { pathname } = useLocation();
  const basePath = pathname.startsWith('/administrator') ? '/administrator' : '/coordinator';
  return (
    <>
      <PageHeader
        title="Student details"
        actions={<Link className="btn btn-primary" to={`${basePath}/students/${encodeURIComponent(studentId)}/schedule`}>View current schedule</Link>}
      />
      <EmptyState>Not built yet.</EmptyState>
    </>
  );
}
