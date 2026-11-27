import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Button, MenuIcon } from '../ui';
import api, { getErrorMessage } from '../api';
import ProfileCard from '../roles/shared/components/ProfileCard';

// Staff header: the name opens the profile in a popup under it, so the page underneath stays as it is.
// Students have a full Profile page instead (their academic details need the room).
// Closes on Esc (focus returns to the name), on a click outside, or on the name again.
export default function ProfileMenu({ user }) {
  const [open, setOpen] = useState(false);
  const [profile, setProfile] = useState(null);
  const [error, setError] = useState('');
  const wrapper = useRef(null);
  const button = useRef(null);

  const load = useCallback(() => {
    setError('');
    api.get('/users/profile')
      .then(({ data }) => setProfile(data))
      .catch((err) => setError(getErrorMessage(err, 'Could not load profile')));
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    if (!profile) load();
    const closeOnOutside = (event) => { if (!wrapper.current?.contains(event.target)) setOpen(false); };
    const closeOnEscape = (event) => { if (event.key === 'Escape') { setOpen(false); button.current?.focus(); } };
    document.addEventListener('mousedown', closeOnOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOnOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open, profile, load]);

  return (
    <div className="profile-menu" ref={wrapper}>
      <button ref={button} type="button" className="app-header-user" title="View your profile"
              aria-expanded={open} aria-controls="profile-popover" onClick={() => setOpen((o) => !o)}>
        <MenuIcon name="profile" />
        <span>{user?.fullName}</span>
      </button>
      {open && (
        <section id="profile-popover" className="profile-popover" aria-label="Your profile">
          {error ? (
            <div className="profile-status">
              <Alert kind="error">{error}</Alert>
              <Button variant="secondary" onClick={load}>Try again</Button>
            </div>
          ) : profile ? (
            <ProfileCard profile={profile} nameAs="h2" />
          ) : (
            <p className="profile-status text-muted" role="status">Loading profile…</p>
          )}
        </section>
      )}
    </div>
  );
}
