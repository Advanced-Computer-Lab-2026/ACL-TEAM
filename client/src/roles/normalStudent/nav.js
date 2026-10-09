const base = '/normal-student';
export default [
  { to: base, label: 'Home', end: true },
  { to: `${base}/schedule`, label: 'My schedule' },
  { to: `${base}/courses`, label: 'Registered courses' },
  { to: `${base}/history`, label: 'Academic history' },
  { to: `${base}/transcript`, label: 'Transcript' },
  { to: `${base}/swap`, label: 'Swap schedule' },
  { to: `${base}/notifications`, label: 'Notifications' },
  { to: `${base}/profile`, label: 'Profile' },
];
