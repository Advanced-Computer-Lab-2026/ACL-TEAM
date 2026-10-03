import { NavLink, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import '../ui/theme.css';

// Every role uses this same layout, so the whole site looks the same.
// nav: [{ to: '/advisor/students', label: 'Students', end?: true }]
export default function DashboardLayout({ roleLabel, nav, children }) {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  const handleLogout = () => {
    if (!window.confirm('Are you sure you want to log out?')) return;
    void logout();
    navigate('/login', { replace: true });
  };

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
          <span>{user?.fullName}</span>
          <button className="btn btn-ghost" onClick={handleLogout}>Log out</button>
        </div>
      </aside>
      <main className="content">{children}</main>
    </div>
  );
}
