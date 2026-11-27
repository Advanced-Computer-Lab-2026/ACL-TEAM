import api from '../../../api';
import useApiData from '../../../hooks/useApiData';
import { useAuth } from '../../../context/AuthContext';
import RoleHome from '../../shared/components/RoleHome';

const base = '/advisor';
const shortcuts = [
  { to: `${base}/students?advisor=mine`, label: 'My assigned students', description: 'Students you advise, with their workflow status', icon: 'students' },
  { to: `${base}/students`, label: 'All students', description: 'Search and filter every advising student', icon: 'students' },
  { to: `${base}/profile`, label: 'Profile', icon: 'profile' },
];

const loadStudents = () => Promise.all([
  api.get('/advisor-students', { params: { advisor: 'mine' } }),
  api.get('/advisor-students'),
]).then(([mine, all]) => ({
  mine: mine.data.students,
  all: all.data.students,
}));

// Advisor home (Req 50-53, 119)
export default function Home() {
  const { user } = useAuth();
  const { data, loading, error, reload } = useApiData(loadStudents, 'Could not load student accounts');

  // The blocking step is derived from the student's records, like every other page shows it.
  const facts = [
    { label: 'GUC email', value: user?.email },
    { label: 'My assigned students', value: data && String(data.mine.length) },
    { label: 'All advising students', value: data && String(data.all.length) },
    { label: 'Pending request or blocked step', value: data && String(data.all.filter((s) => s.blockingStep).length) },
  ];

  return (
    <RoleHome
      subtitle="Advisor" shortcuts={shortcuts} facts={facts}
      loading={loading} errors={error ? [error] : []} onRetry={reload}
    />
  );
}
