import { useLayoutEffect, useRef, useState } from 'react';
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ConfirmDialog, MenuIcon, ThemeToggle } from '../ui';
import { ROLE_PATHS } from '../roles/roleConfig';
import { NotificationsProvider } from '../notifications/NotificationsContext';
import NotificationBell from '../notifications/NotificationBell';
import ProfileMenu from './ProfileMenu';

// Students have a Profile page; staff see their profile in a popup from the header.
const STUDENT_ROLES = ['Normal Student', 'Advising Student'];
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
  const { pathname } = useLocation();
  const navRef = useRef(null);
  const pillRef = useRef(null);
  const lastPillTop = useRef(null);
  const mainRef = useRef(null);
  const firstPage = useRef(true);

  // The active highlight is one pill over the links, holding a dark-text copy of the menu so whatever it covers
  // reads as selected. On a page change it stretches to the new item: the edge in the direction of travel moves
  // first and the other edge catches up (theme.css, .nav-pill).
  useLayoutEffect(() => {
    const nav = navRef.current;
    const pill = pillRef.current;
    if (!nav || !pill) return undefined;
    const place = () => {
      const links = [...nav.querySelectorAll(':scope > .nav-link')];
      const active = links.find((link) => link.classList.contains('active'));
      if (!active) { pill.dataset.hidden = ''; lastPillTop.current = null; return; }
      const top = active.offsetTop;
      if (lastPillTop.current === null) delete pill.dataset.direction; // first place, or back from no active item: no travel
      else if (top !== lastPillTop.current) pill.dataset.direction = top > lastPillTop.current ? 'down' : 'up';
      lastPillTop.current = top;
      pill.style.setProperty('--pill-box', `${Math.max(...links.map((link) => link.offsetTop + link.offsetHeight))}px`);
      pill.style.setProperty('--pill-top', `${top}px`);
      pill.style.setProperty('--pill-end', `${top + active.offsetHeight}px`);
      delete pill.dataset.hidden;
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(nav);
    return () => observer.disconnect();
  }, [pathname, searchPrefix]);

  // On a page change the new page's blocks fade in one after another (main[data-entering] in theme.css).
  useLayoutEffect(() => {
    if (firstPage.current) { firstPage.current = false; return undefined; }
    const main = mainRef.current;
    main.setAttribute('data-entering', '');
    const timer = setTimeout(() => main.removeAttribute('data-entering'), 700);
    return () => { clearTimeout(timer); main.removeAttribute('data-entering'); };
  }, [pathname]);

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
            <span>Slotboard</span>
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
        <nav id="sidebar-menu" aria-label="Main" ref={navRef}>
          <span className="nav-pill" ref={pillRef} aria-hidden="true" data-hidden="">
            {filteredNav.map((item) => (
              <span key={item.to} className="nav-pill-item">
                <span className="sidebar-item-icon"><MenuIcon name={item.icon || (item.end ? 'home' : item.to.split('/').pop())} /></span>
                <span className="sidebar-label nav-label">{item.label}</span>
              </span>
            ))}
          </span>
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
            <ThemeToggle />
            <NotificationBell />
            {STUDENT_ROLES.includes(user?.role) ? (
              <Link className="app-header-user" to={`${home}/profile`} title="View your profile">
                <MenuIcon name="profile" />
                <span>{user?.fullName}</span>
              </Link>
            ) : (
              <ProfileMenu user={user} />
            )}
          </div>
        </header>
        <main ref={mainRef}>{children}</main>
      </div>
      {!isLogoutDialogOpen && <AdvisingReminderPopup base={home} />}
      <ConfirmDialog open={isLogoutDialogOpen} title="Log out?" message="Are you sure you want to log out?"
                     confirmLabel="Log out" onConfirm={confirmLogout} onCancel={dismissLogoutDialog} />
    </div>
  );
}
