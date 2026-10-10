import { useEffect } from 'react';
import { PageHeader, Card, Button, Alert, Badge, EmptyState } from '../../../ui';
import { useNotifications } from '../../../notifications/NotificationsContext';

// Req 5 - all roles. Shares its data with the header bell, so marking here updates the badge.
export default function Notifications() {
  const { notifications, unreadCount, loaded, error, loadList, markRead, markAllRead } = useNotifications();

  useEffect(() => { loadList(); }, [loadList]);

  if (!loaded && !error) return <PageHeader title="Notifications" subtitle="Loading…" />;

  const typeTone = { info: 'neutral', warning: 'warning', success: 'success', error: 'danger' };

  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle={unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
        actions={
          unreadCount > 0 && (
            <Button variant="secondary" onClick={markAllRead}>Mark all as read</Button>
          )
        }
      />

      {error && <Alert kind="error">{error}</Alert>}

      {notifications.length === 0 ? (
        <EmptyState>No notifications yet.</EmptyState>
      ) : (
        <div className="stack">
          {notifications.map((n) => (
            <Card key={n._id}>
              <div className="notification-item">
                <div className="notification-body">
                  <div className="notification-meta">
                    {!n.read && <span className="unread-dot" title="Unread" />}
                    <Badge tone={typeTone[n.type] || 'neutral'}>{n.type || 'info'}</Badge>
                    <span className="text-muted text-small">{new Date(n.createdAt).toLocaleString()}</span>
                  </div>
                  <p className={n.read ? 'm-0' : 'm-0 notification-unread'}>{n.message}</p>
                </div>
                {!n.read && (
                  <Button variant="secondary" onClick={() => markRead(n._id)}>Mark read</Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
