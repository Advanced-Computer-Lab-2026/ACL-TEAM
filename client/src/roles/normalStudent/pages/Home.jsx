import { Badge, WorkflowBadge } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import useApiData from '../../../hooks/useApiData';
import RoleHome from '../../shared/components/RoleHome';
import { formatDate, plural, show, standingTone } from '../../shared/homeFormat';

const base = '/normal-student';
const shortcuts = [
  { to: `${base}/schedule`, label: 'My schedule', description: 'View, print or download your weekly schedule', icon: 'schedule' },
  { to: `${base}/courses`, label: 'Registered courses', description: 'Courses, credit hours and session details', icon: 'courses' },
  { to: `${base}/swap`, label: 'Swap schedule', description: 'See eligible groups before the swap deadline', icon: 'swap' },
  { to: `${base}/profile`, label: 'Profile', icon: 'profile' },
];

const getData = (url) => api.get(url).then((res) => res.data);

// The swap endpoint answers 403 once the deadline has passed; that is a state, not an error.
const loadSwap = () => getData('/schedule-swaps/eligible').catch((err) => {
  if (err.response?.status === 403) return { closed: getErrorMessage(err) };
  throw err;
});

function swapStatus(swap) {
  if (swap.closed) return 'Closed';
  if (!swap.term) return 'No current term';
  return `Open until ${formatDate(swap.term.swapDeadline)} · ${plural(swap.groups.length, 'eligible group')}`;
}

// Normal Student home (Req 4, 31-34)
export default function Home() {
  const profile = useApiData(() => getData('/users/profile'), 'Could not load your details');
  const courses = useApiData(() => getData('/students/me/registered-courses'), 'Could not load your registered courses');
  const swap = useApiData(loadSwap, 'Could not load schedule swap options');
  const sources = [profile, courses, swap];
  const p = profile.data;
  const c = courses.data;

  const facts = [
    { label: 'Student ID', value: p && show(p.studentId) },
    { label: 'GUC email', value: p?.email },
    { label: 'Major', value: p && `${show(p.major)} · Semester ${show(p.currentSemester)}` },
    { label: 'Study group', value: p && show(p.studyGroup) },
    { label: 'Academic standing', value: p && (p.academicStanding ? <Badge tone={standingTone(p.academicStanding)}>{p.academicStanding}</Badge> : '—') },
    { label: 'Schedule status', value: p && <WorkflowBadge status={p.workflowStatus} /> },
    { label: 'Blocking step', value: p?.blockingStep },
    { label: 'This term', value: c && (c.term ? `${plural(c.courses.length, 'course')} · ${c.totalRegisteredCreditHours} credit hours` : 'No current term') },
    { label: 'Schedule swap', value: swap.data && swapStatus(swap.data) },
  ];

  return (
    <RoleHome
      subtitle="Normal Student" shortcuts={shortcuts} facts={facts}
      loading={sources.some((s) => s.loading)}
      errors={sources.map((s) => s.error).filter(Boolean)}
      onRetry={() => sources.forEach((s) => s.error && s.reload())}
    />
  );
}
