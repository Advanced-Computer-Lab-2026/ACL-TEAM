import { useState, useEffect, useCallback } from 'react';
import { PageHeader, Card, Button, Alert, Badge, EmptyState } from '../../../ui';
import api from '../../../api';

// Req 5 - all roles
export default function Notifications() {
  const [notifications, setNotifications] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const fetchNotifications = useCallback(() => {
    setLoading(true);
    api
      .get('/notifications')
      .then(({ data }) => setNotifications(data))
      .catch((err) => setError(err.response?.data?.message || 'Could not load notifications'))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { fetchNotifications(); }, [fetchNotifications]);

  const markRead = async (id) => {
    try {
      const { data } = await api.patch(`/notifications/${id}/read`);
      setNotifications((prev) =>
        prev.map((n) => (n._id === data._id ? data : n))
      );
    } catch (err) {
      setError(err.response?.data?.message || 'Could not mark as read');
    }
  };

  const markAllRead = async () => {
    try {
      await api.patch('/notifications/read-all');
      setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    } catch (err) {
      setError(err.response?.data?.message || 'Could not mark all as read');
    }
  };

  const unreadCount = notifications.filter((n) => !n.read).length;

  if (loading) return <PageHeader title="Notifications" subtitle="Loading…" />;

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
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
          {notifications.map((n) => (
            <Card key={n._id}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '1rem' }}>
                <div style={{ flex: 1 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginBottom: '0.25rem' }}>
                    {!n.read && (
                      <span
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: '50%',
                          background: 'var(--color-primary)',
                          display: 'inline-block',
                          flexShrink: 0,
                        }}
                        title="Unread"
                      />
                    )}
                    <Badge tone={typeTone[n.type] || 'neutral'}>{n.type || 'info'}</Badge>
                    <span style={{ color: 'var(--color-muted)', fontSize: '0.875rem' }}>
                      {new Date(n.createdAt).toLocaleString()}
                    </span>
                  </div>
                  <p style={{ margin: 0, fontWeight: n.read ? 400 : 500 }}>{n.message}</p>
                </div>
                {!n.read && (
                  <Button variant="secondary" onClick={() => markRead(n._id)} style={{ flexShrink: 0 }}>
                    Mark read
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
