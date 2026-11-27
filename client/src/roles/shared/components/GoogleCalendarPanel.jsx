import { useId, useRef, useState } from 'react';
import { Alert, ConfirmDialog } from '../../../ui';
import useGoogleCalendar from '../hooks/useGoogleCalendar';
import CalendarIllustration, { GoogleMark } from './CalendarIllustration';

function CalendarIcon({ kind = 'calendar' }) {
  const paths = {
    sync: 'M20 7a8 8 0 0 0-14-2L3 8m0-5v5h5M4 17a8 8 0 0 0 14 2l3-3m0 5v-5h-5',
    calendar: 'M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4M17 3v4M3 10h18M7 14h3M14 14h3',
    clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3 2',
    lock: 'M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5ZM12 15v2',
  };
  return <svg viewBox="0 0 24 24" className="menu-icon" aria-hidden="true" focusable="false"><path d={paths[kind]} /></svg>;
}

function syncDate(value) {
  if (!value || Number.isNaN(new Date(value).getTime())) return 'Not synced yet';
  return new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' }).format(new Date(value));
}

// Shared by the two student roles; staff schedule views never mount this panel.
export default function GoogleCalendarPanel({ hasTerm, fallbackScheduleReady }) {
  const { status, loading, statusError, action, notice, refreshStatus, connect, sync, disconnect } = useGoogleCalendar();
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  const disconnectButton = useRef(null);
  const headingId = useId();
  const hintId = useId();
  const connected = Boolean(status?.connected);
  const reconnect = connected && status?.requiresReconnect;
  const busy = Boolean(action) || loading;
  const unavailable = !status || status.configured === false || Boolean(statusError);
  const scheduleReady = status?.scheduleReady ?? fallbackScheduleReady;
  const canSync = Boolean(hasTerm && scheduleReady);
  const syncHint = !hasTerm ? 'Your schedule can be synced when an academic term is active.'
    : !scheduleReady ? 'Your schedule needs to be processed before you can sync it. You can connect your account now.'
      : 'Sync again whenever your processed schedule changes.';

  const closeDialog = () => {
    setConfirmDisconnect(false);
    disconnectButton.current?.focus();
  };

  return (
    <>
      <section className={`google-calendar-panel${connected ? ' is-linked' : ''}`} aria-labelledby={headingId} aria-busy={busy}>
        <CalendarIllustration connected={connected && !reconnect} />
        <div className="google-calendar-content">
          <div className="google-calendar-heading">
            <div className="google-calendar-eyebrow">
              <span>GOOGLE CALENDAR</span>
              {!loading && !statusError && <span className={`google-calendar-status${connected ? reconnect ? ' needs-reconnect' : ' is-connected' : ''}`}>
                <span className="google-calendar-status-dot" />{connected ? reconnect ? 'Reconnect needed' : 'Connected' : 'Not connected'}
              </span>}
            </div>
            <h2 id={headingId}>{reconnect ? 'Reconnect Your Google Calendar' : connected ? 'Your Schedule, Connected' : 'Link Your Google Calendar'}</h2>
            <p className="google-calendar-intro">{connected
              ? 'Keep your university schedule close at hand.'
              : 'Connect your Google Calendar and bring your university classes together in one place.'}</p>
          </div>

          {connected ? (
            <div className="google-calendar-account">
              <div className="google-calendar-account-icon"><GoogleMark /></div>
              <div className="google-calendar-account-details">
                <strong>{status.email || 'Your Google account'}</strong>
                <span>{reconnect ? 'Authorize again to resume schedule syncing.'
                  : status.lastSyncedAt ? `${status.syncedEventCount || 0} weekly class events · Cairo time` : 'Ready for your first schedule sync'}</span>
                <span>Last synced: {syncDate(status.lastSyncedAt)}{status.lastSyncedAt ? ' · Cairo time' : ''}</span>
              </div>
            </div>
          ) : (
            <ul className="google-calendar-features">
              <li><CalendarIcon kind="sync" /><span>Bring your processed schedule up to date in a click</span></li>
              <li><CalendarIcon /><span>Weekly classes throughout your teaching period</span></li>
              <li><CalendarIcon kind="clock" /><span>Course details, rooms, and university class times</span></li>
            </ul>
          )}

          <div className="google-calendar-feedback">
            {notice && <Alert kind={notice.kind}>{notice.text}</Alert>}
            {statusError && <Alert kind="error">{statusError}</Alert>}
            {!loading && status?.configured === false && <Alert kind="warning">Google Calendar is unavailable right now. Please contact your university administrator.</Alert>}
          </div>

          <div className="google-calendar-actions">
            {statusError ? (
              <button type="button" className="btn btn-secondary google-calendar-connect" onClick={refreshStatus} disabled={busy}>Try checking again</button>
            ) : connected && !reconnect ? (
              <button aria-busy={action === 'sync' || undefined} type="button" className="btn btn-primary google-calendar-connect" onClick={sync}
                disabled={busy || unavailable || !canSync} aria-describedby={hintId}>
                <CalendarIcon kind="sync" />{action === 'sync' ? 'Syncing schedule…' : 'Sync schedule'}
              </button>
            ) : (
              <button aria-busy={loading || action === 'connect' || undefined} type="button" className="btn btn-primary google-calendar-connect" onClick={connect}
                disabled={busy || unavailable}>
                <span className="google-calendar-button-mark"><GoogleMark /></span>
                {loading ? 'Checking connection…' : action === 'connect' ? 'Opening Google…' : reconnect ? 'Reconnect Google Calendar' : 'Connect Google Calendar'}
              </button>
            )}
            {connected && <>
              {status.calendarId && <a className="google-calendar-open" href="https://calendar.google.com/" target="_blank" rel="noopener noreferrer" aria-label="Open Google Calendar in a new tab">Open Google Calendar <span aria-hidden="true">↗</span></a>}
              <button type="button" ref={disconnectButton} className="btn google-calendar-disconnect"
                disabled={busy || unavailable} onClick={() => setConfirmDisconnect(true)}>Disconnect</button>
            </>}
          </div>
          <div className="google-calendar-footer">
            {!loading && !statusError && <p id={hintId} className={`google-calendar-sync-hint${!canSync ? ' is-pending' : ''}`}>{syncHint}</p>}
            <p className="google-calendar-privacy"><CalendarIcon kind="lock" />
              <span>Your permission, your control. We manage only the calendar created for your schedule. You can disconnect at any time.</span>
            </p>
          </div>
        </div>
      </section>
      <ConfirmDialog open={confirmDisconnect} title="Disconnect Google Calendar?"
        message="Your account will stop syncing with the platform. Your existing Google Calendar events will stay in place."
        confirmLabel="Disconnect" busyLabel="Disconnecting…" busy={action === 'disconnect'}
        onCancel={closeDialog} onConfirm={async () => { if (await disconnect()) setConfirmDisconnect(false); }} />
    </>
  );
}
