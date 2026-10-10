import { PageHeader, ShortcutGrid } from '../../../ui';
import { useAuth } from '../../../context/AuthContext';

// The one homepage layout every role uses: a Details section of DetailCards,
// then a Shortcuts grid of that role's most-used pages.
export default function RoleHome({ subtitle, shortcuts, children }) {
  const { user } = useAuth();
  return (
    <>
      <PageHeader title={`Welcome, ${user?.fullName || ''}`} subtitle={subtitle} />
      <section aria-labelledby="home-details-title">
        <h2 id="home-details-title" className="home-section-title">Details</h2>
        <div className="card-grid">{children}</div>
      </section>
      <ShortcutGrid items={shortcuts} />
    </>
  );
}
