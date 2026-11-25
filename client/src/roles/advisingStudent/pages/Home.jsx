import { Link } from 'react-router-dom';
import { Badge, DetailCard, StatGrid } from '../../../ui';
import api from '../../../api';
import useApiData from '../../../hooks/useApiData';
import RoleHome from '../../shared/components/RoleHome';
import NotificationsCard from '../../shared/components/NotificationsCard';
import { formatDate, plural, show, standingTone } from '../../shared/homeFormat';

const base = '/advising-student';
const shortcuts = [
  { to: `${base}/schedule`, label: 'My schedule', description: 'Review, print or download your schedule', icon: 'schedule' },
  { to: `${base}/preferences`, label: 'Update preferences', description: 'Days, times and groups you prefer', icon: 'preferences' },
  { to: `${base}/courses`, label: 'Registered courses', description: 'Courses, credit hours and session details', icon: 'courses' },
  { to: `${base}/history`, label: 'Academic history', description: 'Completed, current and remaining courses', icon: 'history' },
  { to: `${base}/transcript`, label: 'Transcript', description: 'View or download a yearly transcript', icon: 'transcript' },
  { to: `${base}/wallet`, label: 'Wallet', description: 'Balance and transaction history', icon: 'wallet' },
  { to: `${base}/notifications`, label: 'Notifications', icon: 'notifications' },
];

const getData = (url, config) => api.get(url, config).then((res) => res.data);
const loadWallet = () => Promise.all([
  getData('/wallet'),
  getData('/wallet/transactions', { params: { page: 1, limit: 3 } }),
]).then(([wallet, history]) => ({ balance: wallet.balance, transactions: history.transactions }));
const egp = (amount) => `${Number(amount || 0).toLocaleString()} EGP`;

// Advising Student home (Req 4, 15, 31-33, 54, 57, 89)
export default function Home() {
  const profile = useApiData(() => getData('/users/profile'), 'Could not load your details');
  const advisor = useApiData(() => getData('/my-advisor'), 'Could not load your advisor');
  const courses = useApiData(() => getData('/students/me/registered-courses'), 'Could not load your registered courses');
  const prefs = useApiData(() => getData('/preferences/me'), 'Could not load your scheduling preferences');
  const wallet = useApiData(loadWallet, 'Could not load your wallet');
  const p = profile.data;
  const deadline = prefs.data?.deadline;

  return (
    <RoleHome subtitle="Advising Student" shortcuts={shortcuts}>
      <DetailCard title="My status" loading={profile.loading} error={profile.error} onRetry={profile.reload}>
        {p && (
          <dl className="details-list">
            <dt>Student ID</dt><dd>{show(p.studentId)}</dd>
            <dt>Major / semester</dt><dd>{show(p.major)} · Semester {show(p.currentSemester)}</dd>
            <dt>GPA</dt><dd>{show(p.gpa)}</dd>
            <dt>Academic standing</dt>
            <dd>{p.academicStanding ? <Badge tone={standingTone(p.academicStanding)}>{p.academicStanding}</Badge> : '—'}</dd>
            <dt>Workflow status</dt><dd>{show(p.workflowStatus)}</dd>
            {p.blockingStep && <><dt>Blocking step</dt><dd><Badge tone="warning">{p.blockingStep}</Badge></dd></>}
          </dl>
        )}
      </DetailCard>

      <DetailCard
        title="My advisor" loading={advisor.loading} error={advisor.error} onRetry={advisor.reload}
        isEmpty={!advisor.data?.advisor} emptyText="No advisor has been assigned to you yet."
      >
        {advisor.data?.advisor && (
          <dl className="details-list">
            <dt>Name</dt><dd>{advisor.data.advisor.fullName}</dd>
            <dt>GUC email</dt><dd>{advisor.data.advisor.email}</dd>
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
        title="Scheduling preferences" loading={prefs.loading} error={prefs.error} onRetry={prefs.reload}
        footer={<Link to={`${base}/preferences`}>{prefs.data?.preferences ? 'Review or update preferences' : 'Submit preferences'}</Link>}
      >
        {prefs.data && (
          <dl className="details-list">
            <dt>Submitted</dt>
            <dd>
              {prefs.data.preferences
                ? `${plural(prefs.data.preferences.items.length, 'preference')}, updated ${formatDate(prefs.data.preferences.updatedAt)}`
                : 'Not submitted yet'}
            </dd>
            <dt>Advising deadline</dt>
            <dd>
              {deadline?.date ? formatDate(deadline.date) : 'Not set'}{' '}
              <Badge tone={deadline?.open ? 'success' : 'danger'}>{deadline?.open ? 'Open' : 'Closed'}</Badge>
            </dd>
          </dl>
        )}
      </DetailCard>

      <DetailCard
        title="Wallet" loading={wallet.loading} error={wallet.error} onRetry={wallet.reload}
        footer={<Link to={`${base}/wallet`}>View all transactions</Link>}
      >
        {wallet.data && (
          <>
            <p className="stat-value is-primary mb-2">{egp(wallet.data.balance)}</p>
            {wallet.data.transactions.length === 0 ? (
              <p className="text-muted m-0">No transactions yet.</p>
            ) : (
              <ul className="detail-list-items" aria-label="Recent transactions">
                {wallet.data.transactions.map((t) => (
                  <li key={t._id}>
                    <span>{t.type === 'refund' ? 'Refund' : 'Payment'} · {formatDate(t.createdAt)}</span>
                    <span className={t.type === 'refund' ? 'amount-credit' : 'amount-debit'}>
                      {t.type === 'refund' ? '+' : '−'}{egp(t.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </DetailCard>

      <NotificationsCard allNotificationsPath={`${base}/notifications`} />
    </RoleHome>
  );
}
