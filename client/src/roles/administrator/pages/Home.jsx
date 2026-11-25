import { Badge, DetailCard, StatGrid } from '../../../ui';
import api from '../../../api';
import useApiData from '../../../hooks/useApiData';
import RoleHome from '../../shared/components/RoleHome';
import NotificationsCard from '../../shared/components/NotificationsCard';
import { formatDate } from '../../shared/homeFormat';

const base = '/administrator';
const shortcuts = [
  { to: `${base}/terms`, label: 'Academic terms', description: 'Create terms and set advising and swap deadlines', icon: 'terms' },
  { to: `${base}/offerings`, label: 'Course offerings', description: 'Create, update and publish offerings and slots', icon: 'offerings' },
  { to: `${base}/courses`, label: 'Course catalogue', description: 'Create, update or delete catalogue courses', icon: 'courses' },
  { to: `${base}/courses/import`, label: 'Import courses (CSV)', description: 'Add or update many courses from a file', icon: 'upload' },
  { to: `${base}/students`, label: 'Students and accounts', description: 'Find students and change account status', icon: 'students' },
  { to: `${base}/notifications`, label: 'Notifications', icon: 'notifications' },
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

const loadTerm = async () => {
  const picked = pickTerm(await getData('/terms'));
  if (!picked) return null;
  return { ...picked, offerings: await getData(`/offerings/manage/term/${picked.term._id}`) };
};

function Deadline({ date }) {
  const passed = date && new Date(date) < Date.now();
  return <>{formatDate(date)} {date && <Badge tone={passed ? 'neutral' : 'success'}>{passed ? 'Passed' : 'Upcoming'}</Badge>}</>;
}

// Administrator home (Req 6, 10, 16-27, 128)
export default function Home() {
  const termInfo = useApiData(loadTerm, 'Could not load academic terms');
  const courses = useApiData(() => getData('/courses'), 'Could not load the course catalogue');
  const students = useApiData(() => getData('/students'), 'Could not load student accounts');

  const t = termInfo.data?.term;
  const offerings = termInfo.data?.offerings || [];
  const published = offerings.filter((o) => o.published).length;
  const catalogue = courses.data || [];
  const accounts = students.data?.students || [];
  const inactive = accounts.filter((s) => !s.isActive).length;

  return (
    <RoleHome subtitle="Administrator" shortcuts={shortcuts}>
      <DetailCard
        title={termInfo.data ? `${termInfo.data.label}: ${t.name} ${t.academicYear}` : 'Academic term'}
        loading={termInfo.loading} error={termInfo.error} onRetry={termInfo.reload}
        isEmpty={!termInfo.data} emptyText="No academic term has been created yet."
      >
        {t && (
          <dl className="details-list">
            <dt>Term</dt><dd>{formatDate(t.termStart)} – {formatDate(t.termEnd)}</dd>
            <dt>Teaching</dt><dd>{formatDate(t.teachingStart)} – {formatDate(t.teachingEnd)}</dd>
            <dt>Advising deadline</dt><dd><Deadline date={t.advisingDeadline} /></dd>
            <dt>Swap deadline</dt><dd><Deadline date={t.swapDeadline} /></dd>
          </dl>
        )}
      </DetailCard>

      <DetailCard
        title={t ? `Offerings in ${t.name} ${t.academicYear}` : 'Course offerings'}
        loading={termInfo.loading} error={termInfo.error} onRetry={termInfo.reload}
        isEmpty={!termInfo.data} emptyText="Create an academic term before adding offerings."
      >
        <StatGrid items={[
          { label: 'Offerings', value: offerings.length },
          { label: 'Published', value: published },
          { label: 'Drafts', value: offerings.length - published },
        ]} />
      </DetailCard>

      <DetailCard title="Course catalogue" loading={courses.loading} error={courses.error} onRetry={courses.reload}>
        <StatGrid items={[
          { label: 'Courses', value: catalogue.length },
          { label: 'Core', value: catalogue.filter((c) => c.type === 'core').length },
          { label: 'Electives', value: catalogue.filter((c) => c.type === 'elective').length },
          { label: 'Humanities', value: catalogue.filter((c) => c.type === 'huma').length },
        ]} />
      </DetailCard>

      <DetailCard title="Student accounts" loading={students.loading} error={students.error} onRetry={students.reload}>
        <StatGrid items={[
          { label: 'Students', value: accounts.length },
          { label: 'Active', value: accounts.length - inactive },
          { label: 'Deactivated', value: inactive },
        ]} />
      </DetailCard>

      <NotificationsCard allNotificationsPath={`${base}/notifications`} />
    </RoleHome>
  );
}
