import { Badge } from '../../../ui';
import api from '../../../api';
import useApiData from '../../../hooks/useApiData';
import { useAuth } from '../../../context/AuthContext';
import RoleHome from '../../shared/components/RoleHome';
import { formatDate, plural } from '../../shared/homeFormat';

const base = '/administrator';
const shortcuts = [
  { to: `${base}/terms`, label: 'Academic terms', description: 'Create terms and set advising and swap deadlines', icon: 'terms' },
  { to: `${base}/offerings`, label: 'Course offerings', description: 'Create, update and publish offerings and slots', icon: 'offerings' },
  { to: `${base}/courses`, label: 'Course catalogue', description: 'Create, update or delete catalogue courses', icon: 'courses' },
  { to: `${base}/courses/import`, label: 'Import courses (CSV)', description: 'Add or update many courses from a file', icon: 'upload' },
  { to: `${base}/students`, label: 'Students and accounts', description: 'Find students and change account status', icon: 'students' },
];

const getData = (url) => api.get(url).then((res) => res.data);

// The term running today, else the next one to start, else the most recent.
function pickTerm(terms) {
  const now = Date.now();
  const current = terms.find((t) => new Date(t.termStart) <= now && now <= new Date(t.termEnd));
  if (current) return { term: current, label: 'Current term' };
  const upcoming = terms.filter((t) => new Date(t.termStart) > now)
    .sort((a, b) => new Date(a.termStart) - new Date(b.termStart))[0];
  if (upcoming) return { term: upcoming, label: 'Next term' };
  return terms[0] ? { term: terms[0], label: 'Latest term' } : null;
}

// Resolves to { label, term, offerings }, or { label: 'Academic term' } when no term exists yet.
const loadTerm = async () => {
  const picked = pickTerm(await getData('/terms'));
  if (!picked) return { label: 'Academic term' };
  return { ...picked, offerings: await getData(`/offerings/manage/term/${picked.term._id}`) };
};

function Deadline({ date }) {
  const passed = date && new Date(date) < Date.now();
  return <>{formatDate(date)} {date && <Badge tone={passed ? 'neutral' : 'success'}>{passed ? 'Passed' : 'Upcoming'}</Badge>}</>;
}

// Administrator home (Req 6, 10, 16-27, 128)
export default function Home() {
  const { user } = useAuth();
  const termInfo = useApiData(loadTerm, 'Could not load academic terms');
  const courses = useApiData(() => getData('/courses'), 'Could not load the course catalogue');
  const students = useApiData(() => getData('/students'), 'Could not load student accounts');
  const sources = [termInfo, courses, students];

  const t = termInfo.data?.term;
  const offerings = termInfo.data?.offerings;
  const published = offerings?.filter((o) => o.published).length;
  const accounts = students.data?.students;

  const facts = [
    { label: 'GUC email', value: user?.email },
    { label: termInfo.data?.label || 'Academic term', value: termInfo.data && (t ? `${t.name} ${t.academicYear}` : 'None created yet') },
    { label: 'Advising deadline', value: t && <Deadline date={t.advisingDeadline} /> },
    { label: 'Swap deadline', value: t && <Deadline date={t.swapDeadline} /> },
    { label: 'Offerings this term', value: offerings && `${offerings.length} · ${published} published, ${offerings.length - published} drafts` },
    { label: 'Course catalogue', value: courses.data && plural(courses.data.length, 'course') },
    { label: 'Student accounts', value: accounts && `${accounts.length} · ${accounts.filter((s) => !s.isActive).length} deactivated` },
  ];

  return (
    <RoleHome
      subtitle="Administrator" shortcuts={shortcuts} facts={facts}
      loading={sources.some((s) => s.loading)}
      errors={sources.map((s) => s.error).filter(Boolean)}
      onRetry={() => sources.forEach((s) => s.error && s.reload())}
    />
  );
}
