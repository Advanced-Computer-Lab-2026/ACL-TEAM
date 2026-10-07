// The shared component kit. Import from here, e.g.:
//   import { PageHeader, Card, Button, Field, Table, Alert, Badge, EmptyState } from '../../../ui';
import './theme.css';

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
              {columns.map((c) => <td key={c.key} data-label={c.header}>{c.render ? c.render(row) : row[c.key]}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
