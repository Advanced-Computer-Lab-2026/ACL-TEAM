import api from '../../../api';
import useApiData from '../../../hooks/useApiData';
import { useAuth } from '../../../context/AuthContext';
import RoleHome from '../../shared/components/RoleHome';

const base = '/coordinator';
const shortcuts = [
  { to: `${base}/pending-work`, label: 'Pending work', description: 'Workflow statuses, blocking steps and requests awaiting action', icon: 'schedule' },
  { to: `${base}/extra-hours-requests`, label: 'Extra-hours requests', description: 'Decide Advisor requests for extra credit hours', icon: 'transcript' },
  { to: `${base}/slot-changes`, label: 'Slot-change requests', description: 'Review requests to move a student to another slot', icon: 'swap' },
  { to: `${base}/mandatory-course-removal-requests`, label: 'Mandatory removals', description: 'Decide requests to drop a mandatory course', icon: 'courses' },
  { to: `${base}/graduation-plans`, label: 'Graduation plans', description: 'Submitted and accepted plans, by status and Advisor', icon: 'offerings' },
  { to: `${base}/students`, label: 'Students', description: 'Search and filter every student and open their details', icon: 'students' },
  { to: `${base}/advisors`, label: 'Advisors and assignments', description: 'Add or remove advisors and assign students', icon: 'advisors' },
  { to: `${base}/templates?template=new`, label: 'Create schedule template', description: 'New standard schedule for a major, semester and group', icon: 'add' },
  { to: `${base}/templates`, label: 'Schedule templates', description: 'Review, update and publish templates', icon: 'templates' },
];

const getData = (url) => api.get(url).then((res) => res.data);

// Coordinator home (Req 6-9, 11-14, 28-30, and the parts of the Req 122 dashboard
// the backend supports today: workflow status, blocking steps and advisor coverage).
export default function Home() {
  const { user } = useAuth();
  const students = useApiData(() => getData('/students'), 'Could not load students');
  const advisors = useApiData(() => getData('/advisors'), 'Could not load advisors');
  const templates = useApiData(() => getData('/standard-schedule-groups/templates'), 'Could not load schedule templates');
  const sources = [students, advisors, templates];

  const list = students.data?.students;
  const advising = list?.filter((s) => s.role === 'Advising Student') || [];
  const templateList = templates.data?.templates;
  const published = templateList?.filter((t) => t.status === 'Published').length;

  const facts = [
    { label: 'GUC email', value: user?.email },
    { label: 'Students', value: list && `${list.length} · ${list.length - advising.length} normal, ${advising.length} advising` },
    { label: 'Blocked on a workflow step', value: list && String(list.filter((s) => s.blockingStep).length) },
    { label: 'Advising students without an advisor', value: list && String(advising.filter((s) => !s.advisor).length) },
    { label: 'Advisors', value: advisors.data && String(advisors.data.length) },
    { label: 'Schedule templates', value: templateList && `${published} published · ${templateList.length - published} drafts` },
  ];

  return (
    <RoleHome
      subtitle="Coordinator" shortcuts={shortcuts} facts={facts}
      loading={sources.some((s) => s.loading)}
      errors={sources.map((s) => s.error).filter(Boolean)}
      onRetry={() => sources.forEach((s) => s.error && s.reload())}
    />
  );
}
