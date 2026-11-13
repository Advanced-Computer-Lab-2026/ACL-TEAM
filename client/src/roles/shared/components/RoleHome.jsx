import { ShortcutGrid } from '../../../ui';
import { useAuth } from '../../../context/AuthContext';

// The one homepage layout every role uses: a welcome banner, a Shortcuts grid of
// that role's most-used pages, then a Details section of DetailCards.
export default function RoleHome({ subtitle, shortcuts, children }) {
  const { user } = useAuth();
  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return (
    <>
      <header className="home-hero">
        <p className="home-hero-role">{subtitle}</p>
        <h1>{`Welcome, ${user?.fullName || ''}`}</h1>
        <p className="home-hero-date">{today}</p>
      </header>
      <ShortcutGrid items={shortcuts} />
      <section aria-labelledby="home-details-title">
        <h2 id="home-details-title" className="home-section-title">Details</h2>
        <div className="home-grid">{children}</div>
      </section>
    </>
  );
}
