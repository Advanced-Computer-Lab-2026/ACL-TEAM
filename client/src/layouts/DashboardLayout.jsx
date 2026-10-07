import { useState } from 'react';
import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import '../ui/theme.css';

// Every role uses this same layout, so the whole site looks the same.
// nav: [{ to: '/advisor/students', label: 'Students', end?: true }]
export default function DashboardLayout({ roleLabel, nav, children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [isLogoutDialogOpen, setIsLogoutDialogOpen] = useState(false);

  const handleLogout = () => {
    setIsLogoutDialogOpen(true);
  };

  const confirmLogout = () => {
    void logout();
    navigate('/login', { replace: true });
  };

  const dismissLogoutDialog = () => setIsLogoutDialogOpen(false);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="sidebar-brand">
          Schedule Management
          <span className="role-tag">{roleLabel}</span>
        </div>
        <nav aria-label="Main">
          {nav.map((item) => (
            <NavLink key={item.to} to={item.to} end={item.end}
                     className={({ isActive }) => 'nav-link' + (isActive ? ' active' : '')}>
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-footer">
          <span className="sidebar-user-name">{user?.fullName}</span>
          <button className="btn btn-ghost logout-button" onClick={handleLogout}>Log out</button>
        </div>
      </aside>
      <main className="content">{children}</main>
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
