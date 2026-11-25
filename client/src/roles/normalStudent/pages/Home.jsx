import { Badge, DetailCard, StatGrid } from '../../../ui';
import api, { getErrorMessage } from '../../../api';
import useApiData from '../../../hooks/useApiData';
import RoleHome from '../../shared/components/RoleHome';
import NotificationsCard from '../../shared/components/NotificationsCard';
import { formatDate, show, standingTone } from '../../shared/homeFormat';

const base = '/normal-student';
const shortcuts = [
  { to: `${base}/schedule`, label: 'My schedule', description: 'View, print or download your weekly schedule', icon: 'schedule' },
  { to: `${base}/courses`, label: 'Registered courses', description: 'Courses, credit hours and session details', icon: 'courses' },
  { to: `${base}/swap`, label: 'Swap schedule', description: 'See eligible groups before the swap deadline', icon: 'swap' },
  { to: `${base}/notifications`, label: 'Notifications', icon: 'notifications' },
  { to: `${base}/profile`, label: 'Profile', icon: 'profile' },
];

const getData = (url) => api.get(url).then((res) => res.data);

// The swap endpoint answers 403 once the deadline has passed; that is a state, not an error.
const loadSwap = () => getData('/schedule-swaps/eligible').catch((err) => {
  if (err.response?.status === 403) return { closed: getErrorMessage(err) };
  throw err;
});

// Normal Student home (Req 4, 31-34)
export default function Home() {
  const profile = useApiData(() => getData('/users/profile'), 'Could not load your details');
  const courses = useApiData(() => getData('/students/me/registered-courses'), 'Could not load your registered courses');
  const swap = useApiData(loadSwap, 'Could not load schedule swap options');
  const p = profile.data;

  return (
    <RoleHome subtitle="Normal Student" shortcuts={shortcuts}>
      <DetailCard title="My status" loading={profile.loading} error={profile.error} onRetry={profile.reload}>
        {p && (
          <dl className="details-list">
            <dt>Student ID</dt><dd>{show(p.studentId)}</dd>
            <dt>Major</dt><dd>{show(p.major)}</dd>
            <dt>Current semester</dt><dd>{show(p.currentSemester)}</dd>
            <dt>Academic standing</dt>
            <dd>{p.academicStanding ? <Badge tone={standingTone(p.academicStanding)}>{p.academicStanding}</Badge> : '—'}</dd>
            <dt>Schedule status</dt><dd>{show(p.workflowStatus)}</dd>
            {p.blockingStep && <><dt>Blocking step</dt><dd>{p.blockingStep}</dd></>}
          </dl>
        )}
      </DetailCard>

      <DetailCard
        title={courses.data?.term ? `${courses.data.term.name} ${courses.data.term.academicYear}` : 'This term'}
        loading={courses.loading} error={courses.error} onRetry={courses.reload}
        isEmpty={!courses.data?.term} emptyText="There is no current academic term."
      >
        {courses.data && (
          <StatGrid items={[
            { label: 'Registered courses', value: courses.data.courses.length },
            { label: 'Credit hours', value: courses.data.totalRegisteredCreditHours },
          ]} />
        )}
      </DetailCard>

      <DetailCard
        title="Schedule swap"
        loading={swap.loading} error={swap.error} onRetry={swap.reload}
        isEmpty={Boolean(swap.data?.closed) || !swap.data?.term}
        emptyText={swap.data?.closed || 'There is no current academic term.'}
      >
        {swap.data?.term && (
          <>
            <StatGrid items={[{ label: 'Eligible groups', value: swap.data.groups.length }]} />
            <dl className="details-list">
              <dt>Swap deadline</dt><dd>{formatDate(swap.data.term.swapDeadline)}</dd>
            </dl>
          </>
        )}
      </DetailCard>

      <NotificationsCard allNotificationsPath={`${base}/notifications`} />
    </RoleHome>
  );
}
