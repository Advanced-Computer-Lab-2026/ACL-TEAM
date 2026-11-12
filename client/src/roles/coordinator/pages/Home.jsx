import { Link } from 'react-router-dom';
import { Badge, DetailCard, StatGrid } from '../../../ui';
import api from '../../../api';
import useApiData from '../../../hooks/useApiData';
import RoleHome from '../../shared/components/RoleHome';
import NotificationsCard from '../../shared/components/NotificationsCard';
import { countBy, newestFirst } from '../../shared/homeFormat';

const base = '/coordinator';
const shortcuts = [
  { to: `${base}/pending-work`, label: 'Pending work', description: 'Workflow statuses, blocking steps and requests awaiting action', icon: 'history' },
  { to: `${base}/students`, label: 'Students', description: 'Search and filter every student and open their details', icon: 'students' },
  { to: `${base}/advisors`, label: 'Advisors and assignments', description: 'Add or remove advisors and assign students', icon: 'advisors' },
  { to: `${base}/templates?template=new`, label: 'Create schedule template', description: 'New standard schedule for a major, semester and group', icon: 'add' },
  { to: `${base}/templates`, label: 'Schedule templates', description: 'Review, update and publish templates', icon: 'templates' },
  { to: `${base}/notifications`, label: 'Notifications', icon: 'notifications' },
];

const getData = (url) => api.get(url).then((res) => res.data);

// Coordinator home (Req 6-9, 11-14, 28-30, and the parts of the Req 122 dashboard
// the backend supports today: workflow status, blocking steps and advisor coverage).
export default function Home() {
  const students = useApiData(() => getData('/students'), 'Could not load students');
  const advisors = useApiData(() => getData('/advisors'), 'Could not load advisors');
  const templates = useApiData(() => getData('/standard-schedule-groups/templates'), 'Could not load schedule templates');

  const list = students.data?.students || [];
  const advising = list.filter((s) => s.role === 'Advising Student');
  const unassigned = advising.filter((s) => !s.advisor);
  const blocked = list.filter((s) => s.blockingStep);
  const templateList = templates.data?.templates || [];

  return (
    <RoleHome subtitle="Coordinator" shortcuts={shortcuts}>
      <DetailCard title="Students" loading={students.loading} error={students.error}>
        <StatGrid items={[
          { label: 'All students', value: list.length },
          { label: 'Normal students', value: list.length - advising.length },
          { label: 'Advising students', value: advising.length },
          { label: 'Blocked', value: blocked.length },
        ]} />
      </DetailCard>

      <DetailCard
        title="Workflow status" loading={students.loading} error={students.error}
        isEmpty={!list.length} emptyText="There are no students yet."
      >
        <ul className="detail-list-items">
          {countBy(list, 'workflowStatus').map(([status, count]) => (
            <li key={status}><span>{status}</span><Badge>{count}</Badge></li>
          ))}
        </ul>
      </DetailCard>

      <DetailCard
        title="Blocked students" loading={students.loading} error={students.error}
        isEmpty={!blocked.length} emptyText="No student is blocked on a workflow step."
        footer={blocked.length > 5 && <Link to={`${base}/students`}>Filter students by blocking step</Link>}
      >
        <ul className="detail-list-items">
          {newestFirst(blocked).map((s) => (
            <li key={s._id}>
              <Link to={`${base}/students/${s._id}`}>{s.fullName}</Link>
              <span className="text-muted text-small">{s.blockingStep}</span>
            </li>
          ))}
        </ul>
      </DetailCard>

      <DetailCard
        title="Advisor coverage" loading={students.loading || advisors.loading} error={students.error || advisors.error}
        footer={<Link to={`${base}/advisors`}>Manage advisors and assignments</Link>}
      >
        <StatGrid items={[
          { label: 'Advisors in the system', value: advisors.data?.length },
          { label: 'Advising students without an advisor', value: unassigned.length },
        ]} />
      </DetailCard>

      <DetailCard title="Schedule templates" loading={templates.loading} error={templates.error}>
        <StatGrid items={[
          { label: 'Published', value: templateList.filter((t) => t.status === 'Published').length },
          { label: 'Drafts', value: templateList.filter((t) => t.status !== 'Published').length },
        ]} />
      </DetailCard>

      <NotificationsCard allNotificationsPath={`${base}/notifications`} />
    </RoleHome>
  );
}
