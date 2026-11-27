import api from '../../../api';
import useApiData from '../../../hooks/useApiData';
import RoleHome from '../../shared/components/RoleHome';

const base = '/advisor';
// One shortcut per sidebar page, with the sidebar's names and icons.
const shortcuts = [
  { to: `${base}/students`, label: 'Advising students', description: 'Search and filter every advising student', icon: 'students' },
  { to: `${base}/slot-changes`, label: 'Slot-change requests', description: 'Decide on students\' session changes', icon: 'swap' },
  { to: `${base}/extra-hours-requests`, label: 'Extra-hours requests', description: 'Follow the extra hours you requested', icon: 'transcript' },
  { to: `${base}/graduation-plans`, label: 'Graduation plans', description: 'Build and submit your students\' plans', icon: 'advisor' },
];

const loadStudents = () => Promise.all([
  api.get('/advisor-students', { params: { advisor: 'mine' } }),
  api.get('/advisor-students'),
]).then(([mine, all]) => ({
  mine: mine.data.students,
  all: all.data.students,
}));

// What is waiting, from the same lists the Slot-change, Extra-hours and Graduation plans pages show.
const loadWork = () => Promise.all([
  api.get('/schedules/slot-change-requests'),
  api.get('/extra-hours-requests'),
  api.get('/graduation-plans/mine'),
]).then(([slotChanges, extraHours, plans]) => ({
  slotChanges: slotChanges.data.requests.filter((r) => r.status === 'Pending').length,
  extraHours: extraHours.data.requests.filter((r) => r.decision?.status === 'Pending').length,
  draftPlans: (plans.data.students || []).filter(({ plan }) => plan && (plan.status || 'Draft') === 'Draft').length,
}));

// Advisor home (Req 50-53, 119)
export default function Home() {
  const students = useApiData(loadStudents, 'Could not load student accounts');
  const work = useApiData(loadWork, 'Could not load your waiting requests');
  const count = (value) => (value === undefined ? undefined : String(value));

  // The blocking step is derived from the student's records, like every other page shows it.
  const facts = [
    { label: 'My assigned students', value: count(students.data?.mine.length) },
    { label: 'All advising students', value: count(students.data?.all.length) },
    { label: 'My students with a pending request or blocked step', value: count(students.data?.mine.filter((s) => s.blockingStep).length) },
    { label: 'Slot-change requests waiting for a decision', value: count(work.data?.slotChanges) },
    { label: 'Extra-hours requests waiting for a decision', value: count(work.data?.extraHours) },
    { label: 'Graduation plans still in draft', value: count(work.data?.draftPlans) },
  ];

  return (
    <RoleHome
      subtitle="Advisor" shortcuts={shortcuts} facts={facts}
      loading={students.loading || work.loading}
      errors={[students.error, work.error].filter(Boolean)}
      onRetry={() => { if (students.error) students.reload(); if (work.error) work.reload(); }}
    />
  );
}
