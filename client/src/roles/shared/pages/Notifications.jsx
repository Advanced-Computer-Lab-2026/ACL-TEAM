import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { PageHeader, Card, Button, Alert, Badge, EmptyState, Field, formatDateTime } from '../../../ui';
import { useNotifications } from '../../../notifications/NotificationsContext';
import { useAuth } from '../../../context/AuthContext';
import {
  NOTIFICATION_CATEGORY_LABELS,
  COORDINATOR_ENTITY_PATHS,
  categoriesForRole,
  categoryLabel,
} from '../../../notifications/notificationCategories';

// Req 5 - all roles. Shares its data with the header bell, so marking here updates the badge.
export default function Notifications() {
  const { user } = useAuth();
  const { notifications, unreadCount, loaded, error, loadList, markRead, markAllRead } = useNotifications();
  const [selectedCategory, setSelectedCategory] = useState('');
  const [onlyUnread, setOnlyUnread] = useState(false);

  useEffect(() => { loadList(); }, [loadList]);

  if (!loaded && !error) return <><PageHeader title="Notifications" /><Alert>Loading notifications…</Alert></>;

  const typeTone = { info: 'neutral', warning: 'warning', success: 'success', error: 'danger' };
  const roleCategories = categoriesForRole(user?.role);

  const visibleNotifications = notifications.filter((n) => {
    const cat = n.category || 'general';
    if (user?.role && ROLE_FILTERED_ROLES.has(user.role) && !roleCategories.includes(cat)) {
      return false;
    }
    if (selectedCategory && cat !== selectedCategory) return false;
    if (onlyUnread && n.read) return false;
    return true;
  });

  return (
    <>
      <PageHeader
        title="Notifications"
        subtitle={unreadCount > 0 ? `${unreadCount} unread` : 'All caught up'}
        actions={
          <div className="toolbar is-flush">
            <Button variant="secondary" onClick={loadList}>Refresh</Button>
            {unreadCount > 0 && (
              <Button variant="secondary" onClick={markAllRead}>Mark all as read</Button>
            )}
          </div>
        }
      />

      {error && <Alert kind="error">{error}</Alert>}

      <div className="toolbar mb-3">
        <Field
          as="select"
          name="category"
          label="Category"
          value={selectedCategory}
          onChange={(e) => setSelectedCategory(e.target.value)}
        >
          <option value="">All categories</option>
          {roleCategories.map((cat) => (
            <option key={cat} value={cat}>
              {NOTIFICATION_CATEGORY_LABELS[cat] || cat}
            </option>
          ))}
        </Field>
        <Button
          variant={onlyUnread ? 'primary' : 'secondary'}
          onClick={() => setOnlyUnread((v) => !v)}
        >
          {onlyUnread ? 'Showing unread only' : 'Show unread only'}
        </Button>
      </div>

      {error && notifications.length === 0 ? null : visibleNotifications.length === 0 ? (
        <EmptyState>No notifications yet.</EmptyState>
      ) : (
        <div className="stack">
          {visibleNotifications.map((n) => {
            const catLabel = categoryLabel(n.category);
            return (
              <Card key={n._id}>
                <div className="notification-item">
                  <div className="notification-body">
                    <div className="notification-meta">
                      {!n.read && <span className="unread-dot" title="Unread" />}
                      <Badge tone={typeTone[n.type] || 'neutral'}>{n.type || 'info'}</Badge>
                      {catLabel && <Badge tone="info">{catLabel}</Badge>}
                      <span className="text-muted text-small">{formatDateTime(n.createdAt)}</span>
                    </div>
                    <p className={n.read ? 'm-0' : 'm-0 notification-unread'}>{n.message}</p>
                    {n.meta?.studentName && (
                      <p className="text-muted text-small mt-2 mb-0">
                        Student: {n.meta.studentName}{n.meta.studentId ? ` (${n.meta.studentId})` : ''}
                        {user?.role === 'Coordinator' && COORDINATOR_ENTITY_PATHS[n.meta.entityType]?.(n.meta.entityId) && (
                          <> · <Link to={COORDINATOR_ENTITY_PATHS[n.meta.entityType](n.meta.entityId)}>Open</Link></>
                        )}
                      </p>
                    )}
                  </div>
                  {!n.read && (
                    <Button variant="secondary" onClick={() => markRead(n._id)}>Mark read</Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}

const ROLE_FILTERED_ROLES = new Set(['Normal Student', 'Advising Student', 'Advisor']);
