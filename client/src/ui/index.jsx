// The shared component kit. Import from here, e.g.:
//   import { PageHeader, Card, Button, Field, Table, Alert, Badge, EmptyState } from '../../../ui';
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
};

export function MenuIcon({ name }) {
  return (
    <svg className="menu-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {(menuIconPaths[name] || menuIconPaths.home).map((path, index) => <path key={index} d={path} />)}
    </svg>
  );
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {actions && <div>{actions}</div>}
    </div>
  );
}

export function Card({ title, children }) {
  return (
    <section className="card">
      {title && <h2>{title}</h2>}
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
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <Tag id={id} {...props}>{children}</Tag>
      {hint && <p className="field-hint">{hint}</p>}
      {error && <p className="field-error">{error}</p>}
    </div>
  );
}

// kind: info | success | warning | error
export function Alert({ kind = 'info', children }) {
  return <div className={`alert alert-${kind}`} role={kind === 'error' ? 'alert' : 'status'}>{children}</div>;
}

// tone: neutral | success | warning | danger
export function Badge({ tone = 'neutral', children }) {
  return <span className={tone === 'neutral' ? 'badge' : `badge badge-${tone}`}>{children}</span>;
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
          <tr>{columns.map((c) => <th key={c.key}>{c.header}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={row._id || row.id || i} className={onRowClick ? 'clickable' : undefined}
                onClick={onRowClick ? () => onRowClick(row) : undefined}>
              {columns.map((c) => <td key={c.key}>{c.render ? c.render(row) : row[c.key]}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
