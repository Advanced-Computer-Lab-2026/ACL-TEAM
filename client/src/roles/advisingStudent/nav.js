const base = '/advising-student';
export default [
  { to: base, label: 'Home', end: true },
  { to: `${base}/schedule`, label: 'My schedule' },
  { to: `${base}/courses`, label: 'Registered courses' },
  { to: `${base}/history`, label: 'Academic history' },
  { to: `${base}/transcript`, label: 'Transcript' },
  { to: `${base}/preferences`, label: 'Preferences' },
  { to: `${base}/advisor`, label: 'My advisor' },
  { to: `${base}/wallet`, label: 'Wallet' },
  { to: `${base}/notifications`, label: 'Notifications' },
  { to: `${base}/profile`, label: 'Profile' },
];
