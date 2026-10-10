import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { DetailCard, StatGrid } from '../../../ui';
import { useNotifications } from '../../../notifications/NotificationsContext';
import { formatDate } from '../homeFormat';

// Homepage card (Req 5): unread count and the latest notifications, kept in sync with the header bell.
export default function NotificationsCard({ allNotificationsPath }) {
  const { notifications, unreadCount, loaded, error, loadList } = useNotifications();
  useEffect(() => { loadList(); }, [loadList]);
  const latest = notifications.slice(0, 3);

  return (
    <DetailCard
      title="Notifications" loading={!loaded && !error} error={error}
      footer={<Link to={allNotificationsPath}>View all notifications</Link>}
    >
      <StatGrid items={[{ label: 'Unread', value: unreadCount }]} />
      {latest.length === 0 ? (
        <p className="text-muted m-0">No notifications yet.</p>
      ) : (
        <ul className="detail-list-items" aria-label="Latest notifications">
          {latest.map((n) => (
            <li key={n._id} className={n.read ? undefined : 'notification-unread'}>
              <span>{n.message}</span>
              <span className="text-muted text-small nowrap">{formatDate(n.createdAt)}</span>
            </li>
          ))}
        </ul>
      )}
    </DetailCard>
  );
}
