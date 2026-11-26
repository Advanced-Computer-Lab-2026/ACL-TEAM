import { Alert, Button, MenuIcon, ShortcutGrid } from '../../../ui';
import { useAuth } from '../../../context/AuthContext';

// The one homepage layout every role uses: a profile card (teal band with the signed-in name, then
// rows of that role's key facts) beside a Shortcuts card of the role's most-used pages.
// facts: [{ label, value }]. A row is left out when its value is empty (null, undefined, false or ''),
// e.g. because its data did not load; use show() from homeFormat to print an em dash instead.
// loading hides the rows; errors (messages) show above them with a "Try again" button (onRetry).
export default function RoleHome({ subtitle, shortcuts, facts = [], loading = false, errors = [], onRetry }) {
  const { user } = useAuth();
  const rows = facts.filter((fact) => fact.value != null && fact.value !== false && fact.value !== '');
  return (
    <div className="home-layout">
      <section className="card profile-card" aria-busy={loading || undefined}>
        <div className="profile-band">
          <span className="profile-avatar"><MenuIcon name="profile" /></span>
          <div className="profile-who">
            <h1>{user?.fullName || subtitle}</h1>
            <p>{subtitle}</p>
          </div>
        </div>
        {loading ? (
          <p className="profile-status text-muted" role="status">Loading…</p>
        ) : (
          <>
            {errors.length > 0 && (
              <div className="profile-status">
                <Alert kind="error">{errors.map((message) => <div key={message}>{message}</div>)}</Alert>
                {onRetry && <Button variant="secondary" onClick={onRetry}>Try again</Button>}
              </div>
            )}
            {rows.length > 0 && (
              <dl className="profile-facts">
                {rows.map((fact) => (
                  <div key={fact.label}>
                    <dt>{fact.label}</dt>
                    <dd>{fact.value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </>
        )}
      </section>
      <ShortcutGrid items={shortcuts} />
    </div>
  );
}
