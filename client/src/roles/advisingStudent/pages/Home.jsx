import { Badge, WorkflowBadge } from '../../../ui';
import api from '../../../api';
import useApiData from '../../../hooks/useApiData';
import RoleHome from '../../shared/components/RoleHome';
import { formatDate, plural, show, standingTone } from '../../shared/homeFormat';

const base = '/advising-student';
const shortcuts = [
  { to: `${base}/schedule`, label: 'My schedule', description: 'Review, print or download your schedule', icon: 'schedule' },
  { to: `${base}/preferences`, label: 'Update preferences', description: 'Days, times and groups you prefer', icon: 'preferences' },
  { to: `${base}/courses`, label: 'Registered courses', description: 'Courses, credit hours and session details', icon: 'courses' },
  { to: `${base}/history`, label: 'Academic history', description: 'Completed, current and remaining courses', icon: 'history' },
  { to: `${base}/transcript`, label: 'Transcript', description: 'View or download a yearly transcript', icon: 'transcript' },
  { to: `${base}/wallet`, label: 'Wallet', description: 'Balance and transaction history', icon: 'wallet' },
];

const getData = (url) => api.get(url).then((res) => res.data);
const egp = (amount) => `${Number(amount || 0).toLocaleString()} EGP`;

// "3 preferences · deadline 12 Dec 2026" with an Open or Closed badge.
function Preferences({ data }) {
  const { preferences, deadline } = data;
  const submitted = preferences ? plural(preferences.items.length, 'preference') : 'Not submitted';
  return (
    <>
      {submitted} · deadline {deadline?.date ? formatDate(deadline.date) : 'not set'}{' '}
      <Badge tone={deadline?.open ? 'success' : 'danger'}>{deadline?.open ? 'Open' : 'Closed'}</Badge>
    </>
  );
}

// Advising Student home (Req 4, 15, 31-33, 54, 57, 89)
export default function Home() {
  const profile = useApiData(() => getData('/users/profile'), 'Could not load your details');
  const advisor = useApiData(() => getData('/my-advisor'), 'Could not load your advisor');
  const prefs = useApiData(() => getData('/preferences/me'), 'Could not load your scheduling preferences');
  const wallet = useApiData(() => getData('/wallet'), 'Could not load your wallet');
  const sources = [profile, advisor, prefs, wallet];
  const p = profile.data;

  const facts = [
    { label: 'Student ID', value: p && show(p.studentId) },
    { label: 'GUC email', value: p?.email },
    { label: 'Major', value: p && `${show(p.major)} · Semester ${show(p.currentSemester)}` },
    { label: 'GPA', value: p && show(p.gpa) },
    { label: 'Academic standing', value: p && (p.academicStanding ? <Badge tone={standingTone(p.academicStanding)}>{p.academicStanding}</Badge> : '—') },
    { label: 'Advisor', value: advisor.data && (advisor.data.advisor?.fullName || 'Not assigned yet') },
    { label: 'Workflow status', value: p && <WorkflowBadge status={p.workflowStatus} /> },
    { label: 'Blocking step', value: p?.blockingStep && <Badge tone="warning">{p.blockingStep}</Badge> },
    { label: 'Preferences', value: prefs.data && <Preferences data={prefs.data} /> },
    { label: 'Wallet balance', value: wallet.data && egp(wallet.data.balance) },
  ];

  return (
    <RoleHome
      subtitle="Advising Student" shortcuts={shortcuts} facts={facts}
      loading={sources.some((s) => s.loading)}
      errors={sources.map((s) => s.error).filter(Boolean)}
      onRetry={() => sources.forEach((s) => s.error && s.reload())}
    />
  );
}
