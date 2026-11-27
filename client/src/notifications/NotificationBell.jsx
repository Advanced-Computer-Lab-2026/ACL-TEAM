import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Alert, Badge, Button, MenuIcon, formatDateTime } from '../ui';
import { useNotifications } from './NotificationsContext';
import { useAuth } from '../context/AuthContext';
import { COORDINATOR_ENTITY_PATHS, categoryLabel } from './notificationCategories';

// Header bell: the only place notifications are shown. Unread badge plus a scrolling dropdown of
// every notification with mark-as-read and mark-all-as-read.
// Messages are rendered as plain text (React escapes them); never as HTML.
export default function NotificationBell() {
  const { user } = useAuth();
  const { unreadCount, notifications, loading, loaded, error, loadList, markRead, markAllRead } = useNotifications();
  const [open, setOpen] = useState(false);
  const wrapper = useRef(null);
  const button = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    loadList();
    const closeOnOutside = (event) => { if (!wrapper.current?.contains(event.target)) setOpen(false); };
    // Listen on the document: marking an item read removes its button, so focus may leave the dropdown.
    const closeOnEscape = (event) => { if (event.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    document.addEventListener('mousedown', closeOnOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOnOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open, loadList]);

  const badge = unreadCount > 99 ? '99+' : String(unreadCount);

  return (
    <div className="notification-bell" ref={wrapper}>
      <button
        ref={button}
        type="button"
        className="notification-bell-button"
        aria-label={unreadCount ? `Notifications, ${unreadCount} unread` : 'Notifications'}
        aria-expanded={open}
        aria-controls="notification-dropdown"
        onClick={() => setOpen((o) => !o)}
      >
        <MenuIcon name="notifications" />
        {unreadCount > 0 && <span className="notification-badge" aria-hidden="true">{badge}</span>}
      </button>

      {open && (
        <section id="notification-dropdown" className="notification-dropdown" aria-label="Notifications">
          <div className="notification-dropdown-header">
            <h2>Notifications</h2>
            {unreadCount > 0 && <Button variant="secondary" onClick={markAllRead}>Mark all as read</Button>}
          </div>

          {error && <Alert kind="error">{error}</Alert>}
          {!error && loading && !loaded && <p className="notification-dropdown-empty" role="status">Loading…</p>}
          {!error && loaded && notifications.length === 0 && <p className="notification-dropdown-empty">No notifications yet.</p>}

          {notifications.length > 0 && (
            <ul className="notification-dropdown-list">
              {notifications.map((n) => {
                const catLabel = categoryLabel(n.category);
                const openPath = user?.role === 'Coordinator' && COORDINATOR_ENTITY_PATHS[n.meta?.entityType]?.(n.meta.entityId);
                return (
                  <li key={n._id} className={n.read ? undefined : 'is-unread'}>
                    <div className="notification-body">
                      {catLabel && (
                        <div className="notification-meta">
                          <Badge tone="info">{catLabel}</Badge>
                        </div>
                      )}
                      <p className="m-0">{n.message}</p>
                      {n.meta?.studentName && (
                        <p className="text-muted text-small m-0">
                          Student: {n.meta.studentName}{n.meta.studentId ? ` (${n.meta.studentId})` : ''}
                          {openPath && <> · <Link to={openPath} onClick={() => setOpen(false)}>Open</Link></>}
                        </p>
                      )}
                      <span className="text-muted text-small">{formatDateTime(n.createdAt)}</span>
                    </div>
                    {!n.read && (
                      <button type="button" className="notification-mark-read" onClick={() => markRead(n._id)}
                              aria-label={`Mark as read: ${n.message}`} title="Mark as read">
                        <span className="unread-dot" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
