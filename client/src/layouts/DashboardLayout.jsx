import { useEffect, useRef, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import '../ui/theme.css';

// Every role uses the same rail, expandable menu and page layout.
export default function DashboardLayout({ roleLabel, nav, children }) {
  const { user, logout } = useAuth();
  const [pinned, setPinned] = useState(false);
  const [hovering, setHovering] = useState(false);
  const [suppressHover, setSuppressHover] = useState(false);
  const [introOpen, setIntroOpen] = useState(false);
  const [menuSearch, setMenuSearch] = useState('');
  const [logoutDialogOpen, setLogoutDialogOpen] = useState(false);
  const searchRef = useRef(null);
  const cancelLogoutRef = useRef(null);
  const sidebarOpen = pinned || (hovering && !suppressHover) || introOpen;
  const visibleNav = nav.filter((item) => item.label.toLowerCase().includes(menuSearch.trim().toLowerCase()));

  const openLogoutDialog = () => setLogoutDialogOpen(true);
  const cancelLogout = () => setLogoutDialogOpen(false);
  const completeLogout = () => {
    setLogoutDialogOpen(false);
    logout();
  };

  useEffect(() => {
    setIntroOpen(true);
  }, []);

  useEffect(() => {
    if (!logoutDialogOpen) return undefined;
    cancelLogoutRef.current?.focus();
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setLogoutDialogOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [logoutDialogOpen]);

  const openMenuSearch = () => {
    setPinned(true);
    requestAnimationFrame(() => searchRef.current?.focus());
  };

  return (
    <div className="app-shell">
      <aside
        className={`sidebar${sidebarOpen ? ' sidebar-open' : ''}`}
        onMouseEnter={() => {
          setHovering(true);
        }}
        onMouseLeave={() => {
          setHovering(false);
          setIntroOpen(false);
          setSuppressHover(false);
        }}
      >
        <div className="sidebar-rail">
          <button
            className="sidebar-toggle"
            type="button"
            aria-label={pinned ? 'Return sidebar to hover mode' : sidebarOpen ? 'Keep sidebar open' : 'Open sidebar'}
            aria-pressed={pinned}
            title={pinned ? 'Return to hover mode' : sidebarOpen ? 'Keep menu open' : 'Open menu'}
            onClick={() => {
              if (introOpen) {
                setIntroOpen(false);
                setHovering(false);
                return;
              }
              if (pinned) {
                setPinned(false);
                setSuppressHover(true);
              } else {
                setPinned(true);
                setSuppressHover(false);
              }
            }}
          >
            <MenuToggleIcon />
          </button>
          <button className="sidebar-rail-link" type="button" aria-label="Search menu" title="Search menu" onClick={openMenuSearch}>
            <SearchIcon />
          </button>
          <div className="sidebar-rail-footer">
            <button className="sidebar-rail-link" type="button" aria-label="Log out" title="Log out" onClick={openLogoutDialog}>
              <LogoutIcon />
            </button>
          </div>
        </div>

        <section className="sidebar-panel" aria-hidden={!sidebarOpen}>
          <header className="sidebar-panel-brand">
            <strong>Schedule Management</strong>
            <span className="role-tag">{roleLabel}</span>
          </header>
          <label className="sidebar-search-label" htmlFor="sidebar-menu-search">Search menu</label>
          <input
            ref={searchRef}
            id="sidebar-menu-search"
            className="sidebar-search"
            type="search"
            value={menuSearch}
            onChange={(event) => setMenuSearch(event.target.value)}
            placeholder="Menu Search..."
            tabIndex={sidebarOpen ? 0 : -1}
          />
          <footer className="sidebar-panel-footer">
            <span>{user?.fullName}</span>
            <button className="btn btn-ghost" onClick={openLogoutDialog}>Log out</button>
          </footer>
        </section>
        <nav className="sidebar-menu" aria-label="Main menu">
          {visibleNav.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => `sidebar-menu-link${isActive ? ' active' : ''}`}
              title={item.label}
              aria-label={item.label}
                onMouseEnter={() => setHovering(true)}
            >
              <span className="sidebar-menu-icon"><MenuIcon label={item.label} /></span>
              <span className="sidebar-menu-label" aria-hidden={!sidebarOpen}>{item.label}</span>
            </NavLink>
          ))}
          {visibleNav.length === 0 && sidebarOpen && <p className="sidebar-no-results">No matching menu items</p>}
        </nav>
      </aside>
      <main className="content">{children}</main>
      {logoutDialogOpen && (
        <div className="confirmation-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) cancelLogout();
        }}>
          <section className="confirmation-dialog" role="dialog" aria-modal="true" aria-labelledby="logout-dialog-title" aria-describedby="logout-dialog-description">
            <h2 id="logout-dialog-title">Log out?</h2>
            <p id="logout-dialog-description">Are you sure you want to log out of your account?</p>
            <div className="confirmation-actions">
              <button ref={cancelLogoutRef} className="btn btn-secondary" type="button" onClick={cancelLogout}>Cancel</button>
              <button className="btn btn-primary" type="button" onClick={completeLogout}>Log out</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function MenuToggleIcon() {
  return <svg className="rail-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 6h16M4 12h16M4 18h16" /></svg>;
}

function SearchIcon() {
  return <svg className="rail-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 5 5" /></svg>;
}

function LogoutIcon() {
  return <svg className="rail-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M10 17l5-5-5-5M15 12H3" /><path d="M12 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7" /></svg>;
}

function MenuIcon({ label }) {
  const name = label.toLowerCase();
  let icon = 'grid';
  if (name === 'home') icon = 'home';
  else if (/schedule|template|term|offering/.test(name)) icon = 'calendar';
  else if (/student|advisor/.test(name)) icon = 'people';
  else if (/notification/.test(name)) icon = 'bell';
  else if (/profile/.test(name)) icon = 'person';
  else if (/wallet/.test(name)) icon = 'wallet';
  else if (/history|transcript/.test(name)) icon = 'document';
  else if (/preference/.test(name)) icon = 'settings';
  else if (/course/.test(name)) icon = 'book';

  const shapes = {
    home: <><path d="m3 10 9-7 9 7" /><path d="M5 9v11h14V9M9 20v-6h6v6" /></>,
    calendar: <><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /><path d="M8 14h2M14 14h2M8 17h2" /></>,
    people: <><circle cx="9" cy="8" r="3" /><path d="M3 20v-1a6 6 0 0 1 12 0v1M16 5a3 3 0 0 1 0 6M18 14a5 5 0 0 1 3 5v1" /></>,
    bell: <><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" /></>,
    person: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
    wallet: <><rect x="3" y="5" width="18" height="15" rx="2" /><path d="M3 9h18M16 14h2" /></>,
    document: <><path d="M6 3h8l4 4v14H6zM14 3v5h5M9 13h6M9 17h6" /></>,
    settings: <><circle cx="12" cy="12" r="3" /><path d="m19 13 2 1-2 4-2-1-2 1v2h-5v-2l-2-1-2 1-2-4 2-1v-2l-2-1 2-4 2 1 2-1V4h5v2l2 1 2-1 2 4-2 1z" /></>,
    book: <><path d="M4 4h7a3 3 0 0 1 3 3v14a3 3 0 0 0-3-3H4zM20 4h-3a3 3 0 0 0-3 3v14a3 3 0 0 1 3-3h3z" /></>,
    grid: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
  };

  return <svg className="rail-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">{shapes[icon]}</svg>;
}
