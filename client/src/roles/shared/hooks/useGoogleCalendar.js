import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import api, { getErrorMessage } from '../../../api';
import { useToast } from '../../../feedback/ToastContext';

const BASE = '/calendar/google';
const REQUEST_OPTIONS = { withCredentials: true };

export default function useGoogleCalendar() {
  const toast = useToast();
  const location = useLocation();
  const navigate = useNavigate();
  const [callbackResult] = useState(() => new URLSearchParams(location.search).get('calendar'));
  const callbackPending = useRef(callbackResult);
  const callbackCleaned = useRef(false);
  const mounted = useRef(false);
  const statusRequest = useRef(null);
  const busy = useRef(false);
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [statusError, setStatusError] = useState('');
  const [action, setAction] = useState('');
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    if (callbackCleaned.current || !['connected', 'error'].includes(callbackResult)) return;
    callbackCleaned.current = true;
    const search = new URLSearchParams(location.search);
    search.delete('calendar');
    navigate({ pathname: location.pathname, search: search.toString(), hash: location.hash }, { replace: true });
  }, [callbackResult, location.pathname, location.search, location.hash, navigate]);

  const refreshStatus = useCallback(async () => {
    statusRequest.current?.abort();
    const controller = new AbortController();
    statusRequest.current = controller;
    setLoading(true);
    setStatusError('');
    try {
      const { data } = await api.get(`${BASE}/status`, { ...REQUEST_OPTIONS, signal: controller.signal });
      if (!mounted.current || controller.signal.aborted) return;
      if (typeof data?.connected !== 'boolean' || typeof data?.configured !== 'boolean') {
        throw new Error('Could not read your calendar connection. Please try again.');
      }
      setStatus(data);
      if (callbackPending.current === 'connected' && data.connected && !data.requiresReconnect) {
        const text = 'Google Calendar connected. You can now sync your schedule.';
        setNotice({ kind: 'success', text });
        toast.success(text);
      } else if (callbackPending.current === 'error' || callbackPending.current === 'connected') {
        const text = 'Google authorization was not completed. Please try connecting again.';
        setNotice({ kind: 'error', text });
        toast.error(text);
      }
      callbackPending.current = null;
    } catch (error) {
      if (mounted.current && !controller.signal.aborted) {
        setStatusError(getErrorMessage(error, 'Could not check your calendar connection. Please try again.'));
      }
    } finally {
      if (mounted.current && !controller.signal.aborted) setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    mounted.current = true;
    void refreshStatus();
    const onPageShow = (event) => {
      if (!event.persisted) return;
      busy.current = false;
      setAction('');
      void refreshStatus();
    };
    window.addEventListener('pageshow', onPageShow);
    return () => {
      mounted.current = false;
      statusRequest.current?.abort();
      window.removeEventListener('pageshow', onPageShow);
    };
  }, [refreshStatus]);

  const run = async (operation) => {
    if (busy.current || loading || statusError) return false;
    busy.current = true;
    setAction(operation);
    setNotice(null);
    let navigating = false;
    try {
      if (operation === 'connect') {
        const { data } = await api.post(`${BASE}/connect`, null, REQUEST_OPTIONS);
        if (!mounted.current) return false;
        const url = new URL(data.authorizationUrl);
        if (url.protocol !== 'https:' || url.hostname !== 'accounts.google.com'
          || url.pathname !== '/o/oauth2/v2/auth' || url.username || url.password || url.port) {
          throw new Error('Google returned an invalid authorization link. Please try again.');
        }
        window.location.assign(url.href);
        navigating = true;
      } else if (operation === 'sync') {
        const { data } = await api.post(`${BASE}/sync`, null, REQUEST_OPTIONS);
        if (!mounted.current) return false;
        const count = data.eventCount ?? 0;
        const text = `${count} weekly class ${count === 1 ? 'event' : 'events'} synced to Google Calendar.`;
        setStatus((previous) => ({ ...previous, calendarId: data.calendarId,
          lastSyncedAt: data.lastSyncedAt, syncedEventCount: count,
          lastSyncedTerm: data.term?.id, requiresReconnect: false }));
        setNotice({ kind: 'success', text });
        toast.success(text);
        await refreshStatus();
      } else if (operation === 'disconnect') {
        const { data } = await api.delete(`${BASE}/connection`, REQUEST_OPTIONS);
        if (!mounted.current) return false;
        setStatus((previous) => ({ ...previous, connected: false, requiresReconnect: false,
          email: null, calendarId: null, connectedAt: null, lastSyncedAt: null, syncedEventCount: 0 }));
        const kind = data.revoked === false ? 'warning' : 'success';
        const text = data.message || 'Google Calendar disconnected. Existing events were preserved.';
        setNotice({ kind, text });
        toast[kind](text);
        await refreshStatus();
      }
      return true;
    } catch (error) {
      if (mounted.current) {
        const text = error.response?.status === 503
          ? 'Google Calendar is temporarily unavailable. Please try again later or contact your university administrator.'
          : getErrorMessage(error, 'Could not complete the calendar request. Please try again.');
        setNotice({ kind: 'error', text });
        toast.error(text);
        // Refresh can reveal revoked access or a changed processed-schedule status.
        if (operation !== 'connect') await refreshStatus();
      }
      return false;
    } finally {
      if (!navigating) {
        busy.current = false;
        if (mounted.current) setAction('');
      }
    }
  };

  return { status, loading, statusError, action, notice, refreshStatus,
    connect: () => run('connect'), sync: () => run('sync'), disconnect: () => run('disconnect') };
}
