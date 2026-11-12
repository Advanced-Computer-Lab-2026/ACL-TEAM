import { useRef, useState } from 'react';
import { Link, NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { MenuIcon } from '../ui';
import { ROLE_PATHS } from '../roles/roleConfig';
import { NotificationsProvider } from '../notifications/NotificationsContext';
import NotificationBell from '../notifications/NotificationBell';
import AdvisingReminderPopup from '../notifications/AdvisingReminderPopup';
import '../ui/theme.css';

// Every authenticated page uses this same layout (sidebar, header, content), so the whole site looks the same.
// nav: [{ to: '/advisor/students', label: 'Students', end?: true }]
// Notifications live as long as the signed-in shell: they start after login and are torn
// down (timers, requests, listeners) on logout. Keyed by user so a new login starts fresh.
export default function DashboardLayout(props) {
  const { user } = useAuth();
  return (
    <NotificationsProvider key={user?.id}>
      <DashboardShell {...props} />
    </NotificationsProvider>
  );
}

function DashboardShell({ roleLabel, nav, children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [isLogoutDialogOpen, setIsLogoutDialogOpen] = useState(false);
  const [isSidebarPinned, setIsSidebarPinned] = useState(false);
  const [isSidebarHovered, setIsSidebarHovered] = useState(false);
  const [isSidebarFocused, setIsSidebarFocused] = useState(false);
  const [menuSearch, setMenuSearch] = useState('');
  const searchInput = useRef(null);
  const isSidebarOpen = isSidebarPinned || isSidebarHovered || isSidebarFocused;
  const searchPrefix = menuSearch.trim().toLowerCase().replace(/\s+/g, ' ');
  const matchesSearch = (label) => label.toLowerCase().startsWith(searchPrefix);
  const filteredNav = nav.filter((item) => matchesSearch(item.label));
  const showLogout = matchesSearch('Log out');

  const toggleSidebarPin = () => {
    setIsSidebarPinned((pinned) => !pinned);
    setIsSidebarFocused(false);
  };

  const handleLogout = () => {
    setIsLogoutDialogOpen(true);
  };

  const confirmLogout = () => {
    void logout();
    navigate('/login', { replace: true });
  };

  const dismissLogoutDialog = () => setIsLogoutDialogOpen(false);

  const home = ROLE_PATHS[user?.role] || '';

  return (
    <div className={`app-shell${isSidebarOpen ? '' : ' sidebar-collapsed'}`}>
      <aside
        className="sidebar"
        aria-label="Sidebar menu"
        onPointerEnter={(event) => {
          if (event.pointerType !== 'touch') setIsSidebarHovered(true);
        }}
        onPointerLeave={(event) => {
          if (event.pointerType === 'touch') return;
          setIsSidebarHovered(false);
          setIsSidebarFocused(false);
        }}
        onPointerDownCapture={() => setIsSidebarFocused(false)}
        onFocusCapture={(event) => {
          if (event.target.matches(':focus-visible') && event.target.tagName !== 'INPUT') {
            setIsSidebarFocused(true);
          }
        }}
        onBlurCapture={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) setIsSidebarFocused(false);
        }}
      >
        <div className="sidebar-header">
          <button
            className="sidebar-toggle"
            type="button"
            aria-label={isSidebarPinned ? 'Unpin sidebar' : 'Pin sidebar open'}
            aria-controls="sidebar-menu"
            aria-expanded={isSidebarOpen}
            aria-pressed={isSidebarPinned}
            title={isSidebarPinned ? 'Return to hover mode' : 'Keep sidebar open'}
            onClick={toggleSidebarPin}
          >
            <MenuIcon name="menu" />
          </button>
          <div className="sidebar-brand sidebar-label">
            <span>Schedule Management</span>
            <span className="role-tag">{roleLabel}</span>
          </div>
        </div>
        <div className="sidebar-search">
          <button className="sidebar-search-button" type="button" aria-label="Search menu" title="Search menu" onClick={() => {
            setIsSidebarFocused(true);
            searchInput.current?.focus();
          }}>
            <MenuIcon name="search" />
          </button>
          <input
            ref={searchInput}
            className="sidebar-search-input sidebar-label"
            type="text"
            aria-label="Menu search"
            placeholder="Search menu..."
            value={menuSearch}
            tabIndex={isSidebarOpen ? 0 : -1}
            onChange={(event) => setMenuSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') setMenuSearch('');
            }}
          />
          {menuSearch && <button className="sidebar-search-clear sidebar-label" type="button" aria-label="Clear menu search" tabIndex={isSidebarOpen ? 0 : -1} onClick={() => {
            setMenuSearch('');
            searchInput.current?.focus();
          }}><MenuIcon name="close" /></button>}
        </div>
        <nav id="sidebar-menu" aria-label="Main">
          {filteredNav.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end} aria-label={item.label} title={item.label}
                     className={({ isActive }) => 'nav-link' + (isActive ? ' active' : '')}>
              <span className="sidebar-item-icon"><MenuIcon name={item.icon || (item.end ? 'home' : item.to.split('/').pop())} /></span>
              <span className="sidebar-label nav-label">{item.label}</span>
            </NavLink>
          ))}
          {!filteredNav.length && !showLogout && <p className="sidebar-search-empty sidebar-label" role="status">No menu items found.</p>}
        </nav>
        <div className="sidebar-footer">
          <div className="sidebar-user">
            <span className="sidebar-item-icon"><MenuIcon name="profile" /></span>
            <span className="sidebar-user-name sidebar-label">{user?.fullName}</span>
          </div>
          {showLogout && <button className="btn btn-ghost logout-button" aria-label="Log out" title="Log out" onClick={handleLogout}>
            <span className="sidebar-item-icon"><MenuIcon name="logout" /></span>
            <span className="sidebar-label">Log out</span>
          </button>}
        </div>
      </aside>
      <div className="content">
        <header className="app-header">
          <span className="app-header-role">{roleLabel}</span>
          <div className="app-header-actions">
            <NotificationBell allNotificationsPath={`${home}/notifications`} />
            <Link className="app-header-user" to={`${home}/profile`} title="View your profile">
              <MenuIcon name="profile" />
              <span>{user?.fullName}</span>
            </Link>
          </div>
        </header>
        <main>{children}</main>
      </div>
      {!isLogoutDialogOpen && <AdvisingReminderPopup base={home} />}
      {isLogoutDialogOpen && (
        <div className="dialog-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) dismissLogoutDialog();
        }}>
          <section
            className="confirm-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="logout-dialog-title"
            onKeyDown={(event) => {
              if (event.key === 'Escape') dismissLogoutDialog();
            }}
          >
            <h2 id="logout-dialog-title">Log out?</h2>
            <p>Are you sure you want to log out?</p>
            <div className="confirm-dialog-actions">
              <button className="btn btn-secondary" onClick={dismissLogoutDialog} autoFocus>
                Cancel
              </button>
              <button className="btn btn-danger" onClick={confirmLogout}>Log out</button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
