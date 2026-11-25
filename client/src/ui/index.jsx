// The shared component kit. Import from here, e.g.:
//   import { PageHeader, Card, Button, Field, Table, Alert, Badge, EmptyState } from '../../../ui';
import { useEffect, useId, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ROLE_PATHS } from '../roles/roleConfig';
import './theme.css';

const menuIconPaths = {
  menu: ['M4 6h16M4 12h16M4 18h16'],
  search: ['M10.5 3a7.5 7.5 0 1 0 0 15 7.5 7.5 0 0 0 0-15M16 16l5 5'],
  close: ['m6 6 12 12M6 18 18 6'],
  home: ['m3 10 9-7 9 7M5 9v12h5v-7h4v7h5V9'],
  schedule: ['M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4M17 3v4M3 10h18M7 14h3M14 14h3M7 18h3'],
  courses: ['M12 5v15M12 5C9 3 5 3 2 4v15c3-1 7-1 10 1 3-2 7-2 10-1V4c-3-1-7-1-10 1Z'],
  swap: ['M4 7h15l-4-4M20 17H5l4 4M19 7l-4 4M5 17l4-4'],
  history: ['M3 11a9 9 0 1 1 2 7M3 4v7h7M12 7v5l3 2'],
  transcript: ['M6 2h8l4 4v16H6ZM14 2v5h4M9 11h6M9 15h6M9 19h4'],
  preferences: ['M5 3v6M5 13v8M12 3v11M12 18v3M19 3v2M19 9v12M2 9h6v4H2ZM9 14h6v4H9ZM16 5h6v4h-6Z'],
  advisor: ['m2 7 10-4 10 4-10 4-10-4ZM6 9v6c4 3 8 3 12 0V9M22 7v8'],
  advisors: ['m2 7 10-4 10 4-10 4-10-4ZM6 9v6c4 3 8 3 12 0V9M22 7v8'],
  wallet: ['M20 7H5a2 2 0 0 1 0-4h13v4M5 7H3v13h18V7ZM21 11h-6v5h6M17 13.5h.01'],
  notifications: ['M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM9 20a3 3 0 0 0 6 0'],
  profile: ['M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8M4 21v-2a8 8 0 0 1 16 0v2'],
  students: ['M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8M2 21v-3a7 7 0 0 1 14 0v3M17 4a4 4 0 0 1 0 8M18 15a5 5 0 0 1 4 5v1'],
  terms: ['M4 5h16v16H4ZM7 2v6M17 2v6M4 10h16M8 14h2M14 14h2M8 18h2M14 18h2'],
  offerings: ['m12 3 10 5-10 5L2 8l10-5ZM2 12l10 5 10-5M2 16l10 5 10-5'],
  templates: ['M3 4h18v16H3ZM3 9h18M9 9v11M9 14h12'],
  logout: ['M10 3H4v18h6M9 12h13m-5-5 5 5-5 5'],
  add: ['M12 5v14M5 12h14'],
  upload: ['M12 16V4M7 9l5-5 5 5M4 16v4h16v-4'],
};

export function MenuIcon({ name }) {
  return (
    <svg className="menu-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {(menuIconPaths[name] || menuIconPaths.home).map((path, index) => <path key={index} d={path} />)}
    </svg>
  );
}

// meta: optional badges shown in a row under the subtitle.
export function PageHeader({ title, subtitle, meta, actions }) {
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
        {meta && <div className="badge-row">{meta}</div>}
      </div>
      {actions && <div>{actions}</div>}
    </div>
  );
}

// Every list page uses the same controls: ExpandableSearch, then FilterPanel.
// A magnifying-glass button that opens into a search bar. Enter searches (onSubmit); pages that
// search as you type can leave onSubmit out. The close button or Esc closes the bar and calls
// onClear. It starts open when it already has a value or an error. hint and error show under
// the bar; any other props (name, maxLength, inputMode…) go to the input.
export function ExpandableSearch({ label = 'Search', value, onChange, onSubmit, onClear, placeholder, hint, error, ...inputProps }) {
  const [open, setOpen] = useState(Boolean(value) || Boolean(error));
  const inputRef = useRef(null);
  const toggleRef = useRef(null);
  const opened = useRef(false);
  const id = useId();
  useEffect(() => {
    // Closing returns focus to the magnifying glass; opening focuses the input (see onClick).
    if (!open && opened.current) toggleRef.current?.focus();
    opened.current = open;
  }, [open]);
  useEffect(() => { if (error) setOpen(true); }, [error]);
  const close = () => { setOpen(false); onClear?.(); };
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;

  return (
    <div className="expandable-search">
      {!open ? (
        <button ref={toggleRef} type="button" className="btn btn-secondary btn-icon" aria-label={label} aria-expanded="false"
                title={label} onClick={() => { setOpen(true); requestAnimationFrame(() => inputRef.current?.focus()); }}>
          <MenuIcon name="search" />
        </button>
      ) : (
        <>
          <form role="search" className={`search-expand${error ? ' has-error' : ''}`} onSubmit={(event) => { event.preventDefault(); onSubmit?.(); }}>
            <MenuIcon name="search" />
            <input ref={inputRef} className="search-expand-input" type="search" aria-label={label} placeholder={placeholder}
                   aria-describedby={describedBy} aria-invalid={error ? true : undefined} {...inputProps}
                   value={value} onChange={onChange} onKeyDown={(event) => { if (event.key === 'Escape') close(); }} />
            <button type="button" className="search-expand-close" aria-label={`Close ${label.toLowerCase()}`} onClick={close}>
              <MenuIcon name="close" />
            </button>
          </form>
          {hint && <p id={`${id}-hint`} className="field-hint">{hint}</p>}
          {error && <p id={`${id}-error`} className="field-error">{error}</p>}
        </>
      )}
    </div>
  );
}

// Collapsible filters (a native <details>, so it works by keyboard). Open on wide screens,
// collapsed on phones so the list stays in view. activeCount shows in the summary.
export function FilterPanel({ activeCount = 0, children }) {
  const [open] = useState(() => !window.matchMedia('(max-width: 48rem)').matches);
  return (
    <details className="filter-panel" open={open}>
      <summary>Filters{activeCount ? ` (${activeCount} active)` : ''}</summary>
      {children}
    </details>
  );
}

// titleAs: heading tag for the title; use 'h1' when the card is the page's main heading.
export function Card({ title, titleAs: Heading = 'h2', children }) {
  return (
    <section className="card">
      {title && <Heading>{title}</Heading>}
      {children}
    </section>
  );
}

// variant: primary | secondary | danger
export function Button({ variant = 'primary', type = 'button', ...props }) {
  return <button type={type} className={`btn btn-${variant}`} {...props} />;
}

// as: 'input' (default) | 'select' | 'textarea'. For select, pass <option>s as children.
export function Field({ label, error, hint, as: Tag = 'input', children, ...props }) {
  const id = props.id || props.name;
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <Tag id={id} aria-describedby={describedBy} aria-invalid={error ? true : undefined} {...props}>{children}</Tag>
      {hint && <p className="field-hint" id={`${id}-hint`}>{hint}</p>}
      {error && <p className="field-error" id={`${id}-error`}>{error}</p>}
    </div>
  );
}

// kind: info | success | warning | error
export function Alert({ kind = 'info', children }) {
  return <div className={`alert alert-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</div>;
}

// tone: neutral | info | success | warning | danger
export function Badge({ tone = 'neutral', children }) {
  return <span className={tone === 'neutral' ? 'badge' : `badge badge-${tone}`}>{children}</span>;
}

// Dates. The university runs on Cairo time, so every date and time is shown in it,
// whatever the viewer's own time zone. Empty values show as an em dash.
const CAIRO = 'Africa/Cairo';
export function formatDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: CAIRO });
}
export function formatDateTime(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: CAIRO });
}
// Deadlines say which clock they use, so nobody misreads them by a few hours.
export function formatDeadline(value) {
  return value ? `${formatDateTime(value)} (Cairo time)` : '—';
}

// The derived workflow statuses (requirement 6). Done is success, ended without a change is
// neutral, and every other status waits on someone, so it is warning.
const WORKFLOW_TONES = {
  Processed: 'success', 'Schedule Assigned': 'success', 'Swap Completed': 'success',
  'Swap Withdrawn': 'neutral', 'Swap Expired': 'neutral',
};
const WAITING_STATUSES = ['Not Started', 'Draft', 'Reopened', 'Ready for Student Review', 'Change Request Pending',
  'Pending Approval', 'Awaiting Payment Choice', 'Deferred to Next Installment', 'Ready to Process',
  'Swap Request Open', 'Awaiting Advisor Assignment', 'Awaiting Schedule Assignment'];

// Known statuses use the table above; other free text falls back to keywords.
export function workflowTone(status) {
  if (WORKFLOW_TONES[status]) return WORKFLOW_TONES[status];
  if (WAITING_STATUSES.includes(status)) return 'warning';
  const text = String(status || '').toLowerCase();
  if (/reject|block|denied|cancel/.test(text)) return 'danger';
  if (/approv|complete|finali[sz]|confirm|done/.test(text)) return 'success';
  if (/pending|wait|review|request|submit|progress/.test(text)) return 'warning';
  return 'neutral';
}

export function WorkflowBadge({ status }) {
  return status ? <Badge tone={workflowTone(status)}>{status}</Badge> : <Badge>No status</Badge>;
}

// Advising students get the info tone so the two student types are easy to tell apart.
export function StudentTypeBadge({ type }) {
  if (!type) return <Badge>Unknown type</Badge>;
  return <Badge tone={type === 'Advising Student' ? 'info' : 'neutral'}>{type}</Badge>;
}

// Modal confirmation for destructive actions (use instead of window.confirm).
// Closes on Esc, backdrop click or Cancel unless busy. Focus moves to Cancel on open.
//   <ConfirmDialog open={!!target} title="Delete course?" message="..." confirmLabel="Delete"
//                  busy={deleting} onConfirm={doDelete} onCancel={() => setTarget(null)} />
export function ConfirmDialog({
  open, title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', busyLabel = 'Working…',
  busy = false, onConfirm, onCancel,
}) {
  const cancelRef = useRef(null);
  const titleId = useId();

  useEffect(() => {
    if (!open) return undefined;
    cancelRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === 'Escape' && !busy) onCancel();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, busy, onCancel]);

  if (!open) return null;
  return (
    <div className="dialog-backdrop" onMouseDown={(event) => {
      if (event.target === event.currentTarget && !busy) onCancel();
    }}>
      <section className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby={titleId}
               aria-busy={busy || undefined} onKeyDown={(event) => {
                 if (event.key !== 'Tab') return;
                 const controls = [...event.currentTarget.querySelectorAll('button')].filter((node) => !node.disabled);
                 const first = controls[0];
                 const last = controls[controls.length - 1];
                 if (event.shiftKey && document.activeElement === first) {
                   event.preventDefault(); last?.focus();
                 } else if (!event.shiftKey && document.activeElement === last) {
                   event.preventDefault(); first?.focus();
                 }
               }}>
        <h2 id={titleId}>{title}</h2>
        {message && <p>{message}</p>}
        <div className="confirm-dialog-actions">
          <button type="button" className="btn btn-secondary" ref={cancelRef} onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
          <Button variant="danger" onClick={onConfirm} disabled={busy}>{busy ? busyLabel : confirmLabel}</Button>
        </div>
      </section>
    </div>
  );
}

// A reason-entry dialog for the existing schedule reopening command.
// Native modal behavior contains keyboard focus; closing restores the trigger.
export function ReopenScheduleDialog({ open, reason, onReasonChange, busy, error, onConfirm, onCancel }) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const descriptionId = useId();
  useEffect(() => {
    if (!open) return undefined;
    const node = dialogRef.current;
    const trigger = document.activeElement;
    node.showModal();
    node.querySelector('textarea')?.focus();
    return () => {
      node.close();
      if (trigger?.isConnected) trigger.focus();
    };
  }, [open]);

  return (
    <dialog ref={dialogRef} className="confirm-dialog schedule-reopen-dialog" aria-labelledby={titleId}
      aria-describedby={descriptionId} aria-busy={busy || undefined} onKeyDown={event => {
        if (event.key !== 'Tab') return;
        const controls = [...event.currentTarget.querySelectorAll('textarea, button')].filter(node => !node.disabled);
        const first = controls[0];
        const last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault(); last?.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault(); first?.focus();
        }
      }} onCancel={event => {
        event.preventDefault();
        if (!busy) onCancel();
      }}>
      <form onSubmit={event => {
        event.preventDefault();
        if (!busy && reason.trim()) onConfirm();
      }}>
        <h2 id={titleId}>Reopen schedule</h2>
        <p id={descriptionId}>Explain why this schedule needs revision. Your reason will be saved in the schedule history.
          Reopening returns it to Draft and hides the timetable from the student. After revising it,
          validate it and mark it Ready for Student Review before processing again.</p>
        <Field as="textarea" name="reopening-reason" label="Reopening reason" required rows={4} maxLength={2000}
          value={reason} disabled={busy} onChange={event => onReasonChange(event.target.value)} />
        {error && <Alert kind="error">{error}</Alert>}
        <div className="confirm-dialog-actions">
          <Button variant="secondary" disabled={busy} onClick={onCancel}>Cancel</Button>
          <Button type="submit" disabled={busy || !reason.trim()}>{busy ? 'Reopening…' : 'Confirm reopening'}</Button>
        </div>
      </form>
    </dialog>
  );
}

export function EmptyState({ children }) {
  return <div className="empty-state">{children}</div>;
}

// columns: [{ key: 'name', header: 'Name', render?: (row) => node }]
export function Table({ columns, rows, onRowClick, empty = 'Nothing to show yet.' }) {
  if (!rows || rows.length === 0) return <EmptyState>{empty}</EmptyState>;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>{columns.map((c) => <th key={c.key} scope="col">{c.header}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={row._id || row.id || i} className={onRowClick ? 'clickable' : undefined}
                tabIndex={onRowClick ? 0 : undefined}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                onKeyDown={onRowClick ? (event) => {
                  if (event.key === 'Enter' && event.target === event.currentTarget) onRowClick(row);
                } : undefined}>
              {columns.map((c) => <td key={c.key}>{c.render ? c.render(row) : row[c.key]}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Homepage "Details" panel. Shows a loading line, the error, or the empty text
// instead of its children, so every homepage handles those states the same way.
// onRetry (optional) adds a "Try again" button under the error.
export function DetailCard({ title, loading, error, isEmpty, emptyText = 'Nothing to show yet.', footer, onRetry, children }) {
  let body = children;
  if (loading) body = <p className="text-muted m-0" role="status">Loading…</p>;
  else if (error) body = (
    <>
      <Alert kind="error">{error}</Alert>
      {onRetry && <div className="detail-card-footer"><Button variant="secondary" onClick={onRetry}>Try again</Button></div>}
    </>
  );
  else if (isEmpty) body = <EmptyState>{emptyText}</EmptyState>;
  return (
    <section className="card detail-card" aria-busy={loading || undefined}>
      <h2>{title}</h2>
      {body}
      {footer && !loading && !error && <div className="detail-card-footer">{footer}</div>}
    </section>
  );
}

// Key counts inside a DetailCard. items: [{ label: 'Students', value: 12 }]
export function StatGrid({ items }) {
  return (
    <dl className="stat-grid">
      {items.map((item) => (
        <div key={item.label} className="stat">
          <dt>{item.label}</dt>
          <dd className="stat-value">{item.value ?? '—'}</dd>
        </div>
      ))}
    </dl>
  );
}

// Homepage "Shortcuts". items: [{ to, label, description?, icon? }]
// Links outside the signed-in role's own pages are never shown (the backend still
// enforces permissions; this only keeps the menu honest).
export function ShortcutGrid({ items, title = 'Shortcuts' }) {
  const { user } = useAuth();
  const base = ROLE_PATHS[user?.role];
  const allowed = base ? items.filter((item) => item.to === base || item.to.startsWith(`${base}/`)) : [];
  if (!allowed.length) return null;
  return (
    <nav className="shortcut-section" aria-label={title}>
      <h2>{title}</h2>
      <ul className="shortcut-grid">
        {allowed.map((item) => (
          <li key={item.to + item.label}>
            <Link className="shortcut" to={item.to}>
              <span className="shortcut-icon"><MenuIcon name={item.icon || item.to.split(/[/?]/).filter(Boolean).pop()} /></span>
              <span className="shortcut-text">
                <span className="shortcut-label">{item.label}</span>
                {item.description && <span className="shortcut-description">{item.description}</span>}
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
