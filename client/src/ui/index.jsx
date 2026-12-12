// The shared component kit. Import from here, e.g.:
//   import { PageHeader, Card, Button, Field, Table, Alert, Badge, EmptyState } from '../../../ui';
import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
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
  card: ['M3 5h18v14H3ZM3 10h18M7 15h4'],
  notifications: ['M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM9 20a3 3 0 0 0 6 0'],
  profile: ['M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8M4 21v-2a8 8 0 0 1 16 0v2'],
  students: ['M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8M2 21v-3a7 7 0 0 1 14 0v3M17 4a4 4 0 0 1 0 8M18 15a5 5 0 0 1 4 5v1'],
  terms: ['M4 5h16v16H4ZM7 2v6M17 2v6M4 10h16M8 14h2M14 14h2M8 18h2M14 18h2'],
  offerings: ['m12 3 10 5-10 5L2 8l10-5ZM2 12l10 5 10-5M2 16l10 5 10-5'],
  templates: ['M3 4h18v16H3ZM3 9h18M9 9v11M9 14h12'],
  logout: ['M10 3H4v18h6M9 12h13m-5-5 5 5-5 5'],
  add: ['M12 5v14M5 12h14'],
  upload: ['M12 16V4M7 9l5-5 5 5M4 16v4h16v-4'],
  alert: ['M12 3 2 20h20ZM12 10v4M12 17v.01'],
  clock: ['M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3 2'],
  check: ['m4 12 5 5L20 6'],
  eye: ['M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z', 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6'],
  chevron: ['m6 9 6 6 6-6'],
  sun: ['M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41'],
  moon: ['M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z'],
  chart: ['M3 21h18M6 21V11M11 21V4M16 21v-7M21 21V8'],
  map: ['m9 4-6 2v14l6-2 6 2 6-2V4l-6 2-6-2ZM9 4v14M15 6v14'],
};

// Night-mode switch for the header, adapted from Magic UI's Animated Theme Toggler (MIT): the new theme
// spreads from the button in a growing circle. The choice is saved in localStorage; until then the site
// follows the computer's setting, which index.html applies before the first paint.
const isDarkTheme = () => document.documentElement.getAttribute('data-theme') === 'dark';

export function ThemeToggle() {
  const buttonRef = useRef(null);
  const [dark, setDark] = useState(isDarkTheme);
  const [switched, setSwitched] = useState(false);

  // Follow the computer's setting while nothing is saved.
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const follow = (event) => {
      if (localStorage.getItem('theme')) return;
      document.documentElement.setAttribute('data-theme', event.matches ? 'dark' : 'light');
      setDark(event.matches);
    };
    media.addEventListener('change', follow);
    return () => media.removeEventListener('change', follow);
  }, []);

  const toggle = async () => {
    const next = !dark;
    const apply = () => {
      flushSync(() => { setDark(next); setSwitched(true); });
      document.documentElement.setAttribute('data-theme', next ? 'dark' : 'light');
      localStorage.setItem('theme', next ? 'dark' : 'light');
    };
    if (!document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      apply();
      return;
    }
    await document.startViewTransition(apply).ready;
    const { left, top, width, height } = buttonRef.current.getBoundingClientRect();
    const x = left + width / 2;
    const y = top + height / 2;
    const radius = Math.hypot(Math.max(x, window.innerWidth - x), Math.max(y, window.innerHeight - y));
    document.documentElement.animate(
      { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
      { duration: 700, easing: 'ease-in-out', pseudoElement: '::view-transition-new(root)' },
    );
  };

  return (
    <button ref={buttonRef} type="button" className="theme-toggle" aria-label="Night mode" aria-pressed={dark}
            title={dark ? 'Switch to light mode' : 'Switch to night mode'} onClick={toggle}>
      <span key={dark ? 'sun' : 'moon'} className={`theme-toggle-icon${switched ? ' is-new' : ''}`}>
        <MenuIcon name={dark ? 'sun' : 'moon'} />
      </span>
    </button>
  );
}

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
      {actions && <div className="page-header-actions">{actions}</div>}
    </div>
  );
}

// Every list page puts the same two controls on one line: ExpandableSearch, then FilterPanel.
// Closed, the search is a "Search" pill. Open, it is a round search button beside a pill-shaped
// input; the × inside clears the text, and leaving an empty search folds it back into the pill.
// Enter (or the round button) searches (onSubmit); pages that search as you type can leave onSubmit
// out. Esc clears and closes. It starts open when it already has a value or an error. hint and
// error show under the bar; any other props (name, maxLength, inputMode…) go to the input.
export function ExpandableSearch({ label = 'Search', value, onChange, onSubmit, onClear, placeholder, hint, error, ...inputProps }) {
  const [open, setOpen] = useState(Boolean(value) || Boolean(error));
  const inputRef = useRef(null);
  const toggleRef = useRef(null);
  const refocusToggle = useRef(false);
  const wrapperRef = useRef(null);
  const pointerDown = useRef(false);
  const id = useId();
  useEffect(() => {
    // Esc returns focus to the pill; opening focuses the input (see onClick).
    if (!open && refocusToggle.current) { refocusToggle.current = false; toggleRef.current?.focus(); }
  }, [open]);
  useEffect(() => {
    // Track the pointer so a click elsewhere (e.g. on Filters) finishes before the bar folds and moves things.
    if (!open) return undefined;
    const down = () => { pointerDown.current = true; };
    const up = () => setTimeout(() => { pointerDown.current = false; });
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('pointerup', up, true);
    return () => { document.removeEventListener('pointerdown', down, true); document.removeEventListener('pointerup', up, true); };
  }, [open]);
  useEffect(() => { if (error) setOpen(true); }, [error]);
  const clear = () => { onClear?.(); inputRef.current?.focus(); };
  const close = () => { refocusToggle.current = true; setOpen(false); onClear?.(); };
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  // Leaving an empty search folds it back into the pill (after any click in progress has landed).
  const foldIfEmpty = () => {
    if (!inputRef.current?.value && !error && !wrapperRef.current?.contains(document.activeElement)) setOpen(false);
  };

  return (
    <div ref={wrapperRef} className="expandable-search" onBlur={(event) => {
      if (event.currentTarget.contains(event.relatedTarget)) return;
      if (pointerDown.current) document.addEventListener('pointerup', () => setTimeout(foldIfEmpty), { once: true, capture: true });
      else foldIfEmpty();
    }}>
      {!open ? (
        <button ref={toggleRef} type="button" className="search-pill" aria-label={label} aria-expanded="false"
                title={label} onClick={() => { setOpen(true); requestAnimationFrame(() => inputRef.current?.focus()); }}>
          <MenuIcon name="search" />
          <span aria-hidden="true">Search</span>
        </button>
      ) : (
        <>
          <form role="search" className="search-expand" onSubmit={(event) => { event.preventDefault(); onSubmit?.(); }}>
            {onSubmit
              ? <button type="submit" className="search-expand-go" aria-label="Run search" title="Search"><MenuIcon name="search" /></button>
              : <span className="search-expand-go" aria-hidden="true"><MenuIcon name="search" /></span>}
            <div className={`search-expand-field${error ? ' has-error' : ''}`}>
              {/* size makes the bar as wide as its placeholder, so the whole hint text shows. */}
              <input ref={inputRef} className="search-expand-input" type="search" aria-label={label} placeholder={placeholder || 'Search…'}
                     size={Math.max(20, (placeholder || '').length)} aria-describedby={describedBy} aria-invalid={error ? true : undefined} {...inputProps}
                     value={value} onChange={onChange} onKeyDown={(event) => { if (event.key === 'Escape') close(); }} />
              {value && (
                <button type="button" className="search-expand-clear" aria-label={`Clear ${label.toLowerCase()}`} onClick={clear}>
                  <MenuIcon name="close" />
                </button>
              )}
            </div>
          </form>
          {hint && <p id={`${id}-hint`} className="field-hint">{hint}</p>}
          {error && <p id={`${id}-error`} className="field-error">{error}</p>}
        </>
      )}
    </div>
  );
}

// Filters live in a dialog over the page (the page dims behind it), opened from a round sliders
// button that sits on the same line as the search; activeCount shows on the button. Submitting a
// form inside applies the filters and closes the dialog unless a field is invalid; ×, Esc or a
// click on the dimmed page also closes it. Fields that apply as they change need no form.
export function FilterPanel({ activeCount = 0, children }) {
  const dialogRef = useRef(null);
  const buttonRef = useRef(null);
  const titleId = useId();
  const close = () => dialogRef.current?.close();
  const label = activeCount ? `Filters, ${activeCount} active` : 'Filters';
  return (
    <div className="filter-trigger">
      <button ref={buttonRef} type="button" className="filter-button" aria-label={label} title={label}
              aria-haspopup="dialog" onClick={() => dialogRef.current?.showModal()}>
        <MenuIcon name="preferences" />
        {activeCount > 0 && <span className="filter-count" aria-hidden="true">{activeCount}</span>}
      </button>
      <dialog ref={dialogRef} className="filter-dialog" aria-labelledby={titleId}
              onClose={() => buttonRef.current?.focus()}
              onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}
              onSubmit={() => requestAnimationFrame(() => {
                if (!dialogRef.current?.querySelector('[aria-invalid="true"]')) close();
              })}>
        <div className="filter-dialog-inner">
          <div className="filter-dialog-header">
            <h2 id={titleId}>Filters</h2>
            <button type="button" className="filter-dialog-close" aria-label="Close filters" onClick={close}>
              <MenuIcon name="close" />
            </button>
          </div>
          {children}
        </div>
      </dialog>
    </div>
  );
}

// A form in a dialog over the dimmed page, looking like the filters dialog. open shows it; onClose runs on
// Esc or the × button (the form's own Cancel should call it too). It cannot be closed while busy, and a
// click on the dimmed page does not close it, so typed values are not lost by accident. Focus goes back to
// the button that opened it. wide: for forms with a long row of fields, such as a timetable slot.
export function FormDialog({ open, title, onClose, busy = false, wide = false, children }) {
  const dialogRef = useRef(null);
  const openerRef = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      openerRef.current = document.activeElement;
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);
  return (
    <dialog ref={dialogRef} className={wide ? 'form-dialog is-wide' : 'form-dialog'} aria-labelledby={titleId}
            onCancel={(event) => { event.preventDefault(); if (!busy) onClose(); }}
            onClose={() => openerRef.current?.focus()}>
      {open && (
        <div className="form-dialog-inner">
          <div className="form-dialog-header">
            <h2 id={titleId}>{title}</h2>
            <button type="button" className="form-dialog-close" aria-label="Close" onClick={onClose} disabled={busy}>
              <MenuIcon name="close" />
            </button>
          </div>
          {children}
        </div>
      )}
    </dialog>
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
// loading: the button turns into the pill loader (.btn[aria-busy]) while its request runs; the label stays as its accessible name.
export function Button({ variant = 'primary', type = 'button', loading = false, ...props }) {
  return <button type={type} className={`btn btn-${variant}`} aria-busy={loading || undefined} {...props} />;
}

// From Uiverse.io by vinodjangid07 - https://uiverse.io/vinodjangid07/curvy-lionfish-94
// MIT License, Copyright (c) vinodjangid07 (Vinod Jangid)
// Adapted to the site's secondary button: on hover the label fades and the pencil slides to the centre.
// Keyboard focus keeps the label visible. Pass an aria-label naming what is edited, e.g. "Edit Winter 2026/2027".
export function EditButton({ children = 'Edit', type = 'button', ...props }) {
  return (
    <button type={type} className="btn btn-secondary btn-edit" {...props}>
      <span className="btn-edit-label">{children}</span>
      <svg className="btn-edit-icon" viewBox="0 0 512 512" aria-hidden="true" focusable="false">
        <path d="M410.3 231l11.3-11.3-33.9-33.9-62.1-62.1L291.7 89.8l-11.3 11.3-22.6 22.6L58.6 322.9c-10.4 10.4-18 23.3-22.2 37.4L1 480.7c-2.5 8.4-.2 17.5 6.1 23.7s15.3 8.5 23.7 6.1l120.3-35.4c14.1-4.2 27-11.8 37.4-22.2L387.7 253.7 410.3 231zM160 399.4l-9.1 22.7c-4 3.1-8.5 5.4-13.3 6.9L59.4 452l23-78.1c1.4-4.9 3.8-9.4 6.9-13.3l22.7-9.1v32c0 8.8 7.2 16 16 16h32zM362.7 18.7L348.3 33.2 325.7 55.8 314.3 67.1l33.9 33.9 62.1 62.1 33.9 33.9 11.3-11.3 22.6-22.6 14.5-14.5c25-25 25-65.5 0-90.5L453.3 18.7c-25-25-65.5-25-90.5 0zm-47.4 168l-144 144c-6.2 6.2-16.4 6.2-22.6 0s-6.2-16.4 0-22.6l144-144c6.2-6.2 16.4-6.2 22.6 0s6.2 16.4 0 22.6z" />
      </svg>
    </button>
  );
}

// as: 'input' (default) | 'select' | 'textarea'. For select, pass <option>s as children.
// labelAside: optional element shown at the end of the label row, e.g. a "Forgot your password?" link.
export function Field({ label, labelAside, inputAction, error, hint, as: Tag = 'input', children, ...props }) {
  const id = props.id || props.name;
  const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  const control = <Tag id={id} aria-describedby={describedBy} aria-invalid={error ? true : undefined} {...props}>{children}</Tag>;
  return (
    <div className="field">
      {labelAside ? <div className="field-label-row"><label htmlFor={id}>{label}</label>{labelAside}</div> : <label htmlFor={id}>{label}</label>}
      {inputAction ? <div className="field-control">
        {control}
        <div className="field-input-action">{inputAction}</div>
      </div> : control}
      {hint && <p className="field-hint" id={`${id}-hint`}>{hint}</p>}
      {error && <p className="field-error" id={`${id}-error`}>{error}</p>}
    </div>
  );
}

// kind: info | success | warning | error
export function Alert({ kind = 'info', children }) {
  return <div className={`alert alert-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</div>;
}

// From Uiverse.io by Nawsome - https://uiverse.io/Nawsome/curly-goose-54
// MIT License, Copyright (c) Nawsome
// A book turning its pages, for a page whose main content is still loading (smaller loads inside a page
// that is already showing keep <Alert>Loading …</Alert>). The cover uses the site's teal. children is the
// message, e.g. "Loading transcript…"; screen readers hear it as a status.
const BOOK_PAGE_PATH = 'M90,0 L90,120 L11,120 C4.92486775,120 0,115.075132 0,109 L0,11 C0,4.92486775 4.92486775,0 11,0 L90,0 Z M71.5,81 L18.5,81 C17.1192881,81 16,82.1192881 16,83.5 C16,84.8254834 17.0315359,85.9100387 18.3356243,85.9946823 L18.5,86 L71.5,86 C72.8807119,86 74,84.8807119 74,83.5 C74,82.1745166 72.9684641,81.0899613 71.6643757,81.0053177 L71.5,81 Z M71.5,57 L18.5,57 C17.1192881,57 16,58.1192881 16,59.5 C16,60.8254834 17.0315359,61.9100387 18.3356243,61.9946823 L18.5,62 L71.5,62 C72.8807119,62 74,60.8807119 74,59.5 C74,58.1192881 72.8807119,57 71.5,57 Z M71.5,33 L18.5,33 C17.1192881,33 16,34.1192881 16,35.5 C16,36.8254834 17.0315359,37.9100387 18.3356243,37.9946823 L18.5,38 L71.5,38 C72.8807119,38 74,36.8807119 74,35.5 C74,34.1192881 72.8807119,33 71.5,33 Z';

export function PageLoader({ children = 'Loading…' }) {
  return (
    <div className="page-loader" role="status">
      <div className="book-loader" aria-hidden="true">
        <div className="book-loader-cover">
          <ul>
            {[1, 2, 3, 4, 5, 6].map((page) => (
              <li key={page}>
                <svg fill="currentColor" viewBox="0 0 90 120" focusable="false"><path d={BOOK_PAGE_PATH} /></svg>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <span className="page-loader-text">{children}</span>
    </div>
  );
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

// A student's name linking to their page. Hovering or focusing it shows their GUC email in a small
// card above the name; screen readers hear the email as the link's description. Clicks on the card
// (e.g. to select the email) do not reach a clickable table row.
export function StudentName({ to, name, email, ariaLabel, children }) {
  const cardId = useId();
  return (
    <span className="student-name">
      <Link to={to} onClick={(event) => event.stopPropagation()} aria-label={ariaLabel} aria-describedby={email ? cardId : undefined}>{children || name}</Link>
      {email && <span id={cardId} role="tooltip" className="student-name-card" onClick={(event) => event.stopPropagation()}>{email}</span>}
    </span>
  );
}

// Text with a small card above it on hover or keyboard focus, for a detail that would crowd a table,
// such as the price per hour behind a total. note is a string or a list of lines. Screen readers hear
// the card as the text's description.
export function HoverNote({ note, children }) {
  const noteId = useId();
  const lines = Array.isArray(note) ? note : [note];
  return (
    <span className="hover-note">
      <span className="hover-note-text" tabIndex={0} aria-describedby={noteId}>{children}</span>
      <span id={noteId} role="tooltip" className="hover-note-card">
        {lines.map((line) => <span key={line} className="hover-note-line">{line}{' '}</span>)}
      </span>
    </span>
  );
}

// A workflow status pill with what is blocking the student, if anything, as a quiet line under it.
export function WorkflowStatusCell({ status, blockingStep }) {
  return (
    <span className="status-cell">
      <WorkflowBadge status={status} />
      {blockingStep && <span className="status-cell-note">{blockingStep}</span>}
    </span>
  );
}

// Advising students get the info tone so the two student types are easy to tell apart.
// short (optional) drops the word "Student": "Advising" / "Normal", for tables with a Student type column.
export function StudentTypeBadge({ type, short }) {
  if (!type) return <Badge>Unknown type</Badge>;
  return <Badge tone={type === 'Advising Student' ? 'info' : 'neutral'}>{short ? type.replace(/ Student$/, '') : type}</Badge>;
}

// Modal confirmation for destructive actions (use instead of window.confirm).
// Closes on Esc, backdrop click or Cancel unless busy. Focus moves to Cancel on open.
// confirmVariant: 'danger' (default); use 'primary' for weighty but non-destructive steps such as paying.
// One button is always red: Cancel is teal beside a red (negative) action, and red beside a teal one.
//   <ConfirmDialog open={!!target} title="Delete course?" message="..." confirmLabel="Delete"
//                  busy={deleting} onConfirm={doDelete} onCancel={() => setTarget(null)} />
export function ConfirmDialog({
  open, title, message, confirmLabel = 'Confirm', cancelLabel = 'Cancel', busyLabel = 'Working…',
  busy = false, onConfirm, onCancel, confirmVariant = 'danger', children,
}) {
  const cancelRef = useRef(null);
  const titleId = useId();

  // Focus Cancel when the dialog opens (not on every re-render, so typing in a field inside it
  // keeps focus), and return focus to where it was when the dialog closes.
  useEffect(() => {
    if (!open) return undefined;
    const previous = document.activeElement;
    cancelRef.current?.focus();
    return () => { if (previous?.isConnected) previous.focus(); };
  }, [open]);
  useEffect(() => {
    if (!open) return undefined;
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
                 const controls = [...event.currentTarget.querySelectorAll('button, input, select, textarea')].filter((node) => !node.disabled);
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
        {children}
        <div className="confirm-dialog-actions">
          <button type="button" className={confirmVariant === 'danger' ? 'btn btn-secondary' : 'btn btn-danger'} ref={cancelRef} onClick={onCancel} disabled={busy}>
            {cancelLabel}
          </button>
          <Button variant={confirmVariant} onClick={onConfirm} disabled={busy} loading={busy}>{busy ? busyLabel : confirmLabel}</Button>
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
          <Button variant="danger" disabled={busy} onClick={onCancel}>Cancel</Button>
          <Button loading={busy} type="submit" disabled={busy || !reason.trim()}>{busy ? 'Reopening…' : 'Confirm reopening'}</Button>
        </div>
      </form>
    </dialog>
  );
}

export function EmptyState({ children }) {
  return <div className="empty-state">{children}</div>;
}

// columns: [{ key: 'name', header: 'Name', render?: (row) => node }]
// className (optional) is added to the frame, e.g. "table-oneline" to keep every cell on one line.
// label (optional) names the table for screen readers, rowKey (optional) returns each row's key,
// and tableClassName (optional) is added to the <table> itself. renderDetail (optional) returns
// content for a full-width row under a row (e.g. its expanded details), or nothing.
// A column with align: 'end' is right-aligned, for figures such as hours and amounts.
// rowLabel (optional) returns a clickable row's accessible name, e.g. "Open TXN-0001, …".
export function Table({ columns, rows, onRowClick, empty = 'Nothing to show yet.', className, label, rowKey, tableClassName, renderDetail, rowLabel }) {
  if (!rows || rows.length === 0) return <EmptyState>{empty}</EmptyState>;
  return (
    <div className={className ? `table-wrap ${className}` : 'table-wrap'}>
      <table className={tableClassName ? `table ${tableClassName}` : 'table'} aria-label={label}>
        <thead>
          <tr>{columns.map((c) => <th key={c.key} scope="col" className={c.align === 'end' ? 'is-end' : undefined}>{c.header}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, i) => {
            const detail = renderDetail?.(row);
            return (
            <Fragment key={rowKey ? rowKey(row) : (row._id || row.id || i)}>
            <tr className={onRowClick ? 'clickable' : undefined}
                tabIndex={onRowClick ? 0 : undefined}
                aria-label={onRowClick && rowLabel ? rowLabel(row) : undefined}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                onKeyDown={onRowClick ? (event) => {
                  // preventDefault: the same Enter must not also press whatever gets focus when the row opens.
                  if (event.key === 'Enter' && event.target === event.currentTarget) { event.preventDefault(); onRowClick(row); }
                } : undefined}>
              {columns.map((c) => <td key={c.key} className={c.align === 'end' ? 'is-end' : undefined}>{c.render ? c.render(row) : row[c.key]}</td>)}
            </tr>
            {detail && <tr className="table-detail-row"><td colSpan={columns.length}>{detail}</td></tr>}
            </Fragment>
            );
          })}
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

// Detail sheet: the facts about one subject on one card, in headed sections divided by rules
// (not a card per group). <div className="card detail-sheet"><SheetSection title="…"><dl className="fact-grid"><Fact …/></dl></SheetSection></div>
export function SheetSection({ title, children }) {
  return (
    <section className="sheet-section">
      <h2>{title}</h2>
      <div>{children}</div>
    </section>
  );
}

// One labelled fact inside a dl.fact-grid: the label sits above its value.
// className (optional), e.g. "is-span-2" so a long value such as an email stays on one line.
export function Fact({ label, children, className }) {
  return <div className={className}><dt>{label}</dt><dd>{children}</dd></div>;
}

// Key counts inside a DetailCard. items: [{ label: 'Students', value: 12 }]
// items: [{ label, value, key?, detail?, icon?, tone? }]. With onSelect, each stat becomes a toggle tile that
// switches the view: selected is the pressed item's key, controls the id of the content it changes, label names
// the group. icon is a MenuIcon name; tone (primary | warning | success) tints the icon.
export function StatGrid({ items, onSelect, selected, controls, label }) {
  if (onSelect) {
    return (
      <div className="stat-tiles" role="group" aria-label={label}>
        {items.map((item) => (
          <button key={item.key ?? item.label} type="button"
            className={`stat-tile${item.tone ? ` tone-${item.tone}` : ''}${selected === item.key ? ' is-selected' : ''}`}
            aria-pressed={selected === item.key} aria-controls={controls} onClick={() => onSelect(item.key)}>
            <span className="stat-tile-label">
              {item.icon && <span className="stat-tile-icon"><MenuIcon name={item.icon} /></span>}
              {item.label}
              <span className="stat-tile-go"><MenuIcon name="chevron" /></span>
            </span>
            <strong>{item.value ?? '—'}</strong>
            {item.detail && <span className="text-muted text-small">{item.detail}</span>}
          </button>
        ))}
      </div>
    );
  }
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

// Homepage "Shortcuts" card: a grid of tiles, icon over label. items: [{ to, label, description?, icon? }]
// Links outside the signed-in role's own pages are never shown (the backend still
// enforces permissions; this only keeps the menu honest).
export function ShortcutGrid({ items, title = 'Shortcuts' }) {
  const { user } = useAuth();
  const base = ROLE_PATHS[user?.role];
  const allowed = base ? items.filter((item) => item.to === base || item.to.startsWith(`${base}/`)) : [];
  if (!allowed.length) return null;
  return (
    <nav className="card shortcut-section" aria-label={title}>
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
