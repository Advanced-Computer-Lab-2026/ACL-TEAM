import { Link } from 'react-router-dom';
import { Badge, DetailCard, StatGrid } from '../../../ui';
import api from '../../../api';
import useApiData from '../../../hooks/useApiData';
import RoleHome from '../../shared/components/RoleHome';
import NotificationsCard from '../../shared/components/NotificationsCard';
import { countBy, formatDate, newestFirst } from '../../shared/homeFormat';

const base = '/advisor';
const shortcuts = [
  { to: `${base}/students?advisor=mine`, label: 'My assigned students', description: 'Students you advise, with their workflow status', icon: 'students' },
  { to: `${base}/students`, label: 'All students', description: 'Search and filter every student in the database', icon: 'students' },
  { to: `${base}/notifications`, label: 'Notifications', icon: 'notifications' },
  { to: `${base}/profile`, label: 'Profile', icon: 'profile' },
];

const loadStudents = () => Promise.all([
  api.get('/advisor-students', { params: { advisor: 'mine' } }),
  api.get('/advisor-students'),
]).then(([mine, all]) => ({
  mine: mine.data.students,
  all: all.data.students,
}));

const needsAttention = (s) => Boolean(s.pendingRequestType || s.blockingStep);

function StudentList({ students, detail }) {
  return (
    <ul className="detail-list-items">
      {students.map((s) => (
        <li key={s._id}>
          <Link to={`${base}/students/${s._id}`}>{s.fullName}</Link>
          <span className="text-muted text-small">{detail(s)}</span>
        </li>
      ))}
    </ul>
  );
}

// Advisor home (Req 50-53, 119)
export default function Home() {
  const { data, loading, error } = useApiData(loadStudents, 'Could not load student accounts');
  const mine = data?.mine || [];
  const all = data?.all || [];
  const attention = all.filter(needsAttention);

  return (
    <RoleHome subtitle="Advisor" shortcuts={shortcuts}>
      <DetailCard title="Advising students" loading={loading} error={error}>
        {data && (
          <StatGrid items={[
            { label: 'My assigned students', value: mine.length },
            { label: 'All students', value: all.length },
            { label: 'Need attention', value: attention.length },
          ]} />
        )}
      </DetailCard>

      <DetailCard
        title="All students by workflow status" loading={loading} error={error}
        isEmpty={!all.length} emptyText="No student accounts are in the database."
      >
        <ul className="detail-list-items">
          {countBy(all, 'workflowStatus').map(([status, count]) => (
            <li key={status}><span>{status}</span><Badge>{count}</Badge></li>
          ))}
        </ul>
      </DetailCard>

      <DetailCard
        title="Pending requests and blocked steps" loading={loading} error={error}
        isEmpty={!attention.length} emptyText="No students have a pending request or blocked step."
        footer={attention.length > 5 && <Link to={`${base}/students`}>See all students</Link>}
      >
        <StudentList students={newestFirst(attention)} detail={(s) => s.pendingRequestType || s.blockingStep} />
      </DetailCard>

      <DetailCard
        title="Recently updated" loading={loading} error={error}
        isEmpty={!all.length} emptyText="No student accounts are in the database."
      >
        <StudentList students={newestFirst(all)} detail={(s) => formatDate(s.updatedAt)} />
      </DetailCard>

      <NotificationsCard allNotificationsPath={`${base}/notifications`} />
    </RoleHome>
  );
}
