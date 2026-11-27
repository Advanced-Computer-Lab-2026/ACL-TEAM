import { Badge, MenuIcon, formatDate } from '../../../ui';

// The profile card's contents: a teal band (avatar, name, role, status) over the account rows.
// The students' Profile page wraps it in a card with the name as the page's h1; the staff header
// popup (layouts/ProfileMenu.jsx) shows it with the name as an h2.
export default function ProfileCard({ profile, nameAs: Name = 'h1', title }) {
  return (
    <>
      <div className="profile-band">
        <span className="profile-avatar"><MenuIcon name="profile" /></span>
        <div className="profile-who">
          <Name>{profile.fullName}</Name>
          <p>{profile.role}</p>
        </div>
        <Badge tone={profile.isActive ? 'success' : 'danger'}>
          {profile.isActive ? 'Active' : 'Inactive'}
        </Badge>
      </div>
      {title && <h2 className="profile-card-title">{title}</h2>}
      <dl className="profile-facts">
        <div><dt>Email</dt><dd>{profile.email}</dd></div>
        <div><dt>Member since</dt><dd>{formatDate(profile.createdAt)}</dd></div>
      </dl>
    </>
  );
}
