import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import api, { getErrorMessage } from '../api';
import { useToast } from '../feedback/ToastContext';
import { useAuth } from '../context/AuthContext';

// In-app notifications (Req 5) for the signed-in user, shared by the header bell and the
// Notifications page. The unread count is polled with the normal authenticated client
// (Bearer header, never a token in the URL); the backend only returns this user's data.
//
// Mounted inside DashboardLayout, so it starts after login and stops on logout or any
// unmount: the timer, the in-flight request and the visibility listener are all cleaned up.
const NotificationsContext = createContext(null);

const POLL_MS = 30_000;
const MAX_BACKOFF_MS = 5 * 60_000;

export function useNotifications() {
  const value = useContext(NotificationsContext);
  if (!value) throw new Error('useNotifications must be used inside <NotificationsProvider>');
  return value;
}

export function NotificationsProvider({ children }) {
  const toast = useToast();
  const { user } = useAuth();
  const receivesAdvisingReminders = ['Advisor', 'Coordinator'].includes(user?.role);
  const [advisingReminder, setAdvisingReminder] = useState(null);
  const notificationRevision = useRef(0);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notifications, setNotifications] = useState([]);
  const [listState, setListState] = useState({ loading: false, loaded: false, error: '' });

  useEffect(() => {
    let timer = null;
    let controller = null;
    let failures = 0;
    let stopped = false;

    const schedule = () => {
      clearTimeout(timer);
      if (stopped || document.hidden) return; // paused while the tab is hidden
      // Back off on repeated errors: one failure retries at 30s, then 60s, 120s ... up to 5 minutes.
      timer = setTimeout(poll, Math.min(POLL_MS * 2 ** Math.max(0, failures - 1), MAX_BACKOFF_MS));
    };

    const poll = async () => {
      clearTimeout(timer);
      controller?.abort();
      controller = new AbortController();
      const revision = notificationRevision.current;
      try {
        const [count, reminder] = await Promise.all([
          api.get('/notifications/unread-count', { signal: controller.signal }),
          receivesAdvisingReminders
            ? api.get('/advising-reminders', { signal: controller.signal })
            : Promise.resolve({ data: null }),
        ]);
        failures = 0;
        if (!stopped && revision === notificationRevision.current) {
          setUnreadCount(count.data.count);
          setAdvisingReminder(reminder.data?.notification ? reminder.data : null);
        }
      } catch (err) {
        if (err.code === 'ERR_CANCELED') return; // replaced by a newer poll, or unmounted
        failures += 1;
      }
      schedule();
    };

    const onVisibilityChange = () => {
      if (document.hidden) clearTimeout(timer);
      else poll(); // catch up as soon as the user comes back
    };

    poll();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      stopped = true;
      clearTimeout(timer);
      controller?.abort();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [receivesAdvisingReminders]);

  // Loads the full list (newest first) for the dropdown or the Notifications page.
  const loadList = useCallback(async () => {
    setListState((s) => ({ ...s, loading: true, error: '' }));
    try {
      const { data } = await api.get('/notifications');
      setNotifications(data);
      setUnreadCount(data.filter((n) => !n.read).length);
      setAdvisingReminder((current) => current && data.some((n) => n._id === current.notification._id && !n.read) ? current : null);
      setListState({ loading: false, loaded: true, error: '' });
    } catch (err) {
      setListState((s) => ({ ...s, loading: false, error: getErrorMessage(err, 'Could not load notifications') }));
    }
  }, []);

  const markRead = useCallback(async (id) => {
    try {
      const { data } = await api.patch(`/notifications/${id}/read`);
      notificationRevision.current += 1; // Ignore polls started before this mutation.
      setNotifications((list) => list.map((n) => (n._id === data._id ? data : n)));
      setUnreadCount((count) => Math.max(0, count - 1));
      setAdvisingReminder((current) => current?.notification._id === data._id ? null : current);
      return true;
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not mark the notification as read'));
      return false;
    }
  }, [toast]);

  const markAllRead = useCallback(async () => {
    try {
      await api.patch('/notifications/read-all');
      notificationRevision.current += 1;
      setNotifications((list) => list.map((n) => ({ ...n, read: true })));
      setUnreadCount(0);
      setAdvisingReminder(null);
      toast.success('All notifications marked as read');
    } catch (err) {
      toast.error(getErrorMessage(err, 'Could not mark all notifications as read'));
    }
  }, [toast]);

  const value = useMemo(() => ({
    unreadCount, notifications, advisingReminder, ...listState, loadList, markRead, markAllRead,
  }), [unreadCount, notifications, advisingReminder, listState, loadList, markRead, markAllRead]);

  return <NotificationsContext.Provider value={value}>{children}</NotificationsContext.Provider>;
}
