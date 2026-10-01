const base = '/coordinator';
export default [
  { to: base, label: 'Home', end: true },
  { to: `${base}/students`, label: 'Students' },
  { to: `${base}/advisors`, label: 'Advisors' },
  { to: `${base}/templates`, label: 'Schedule templates' },
  { to: `${base}/notifications`, label: 'Notifications' },
  { to: `${base}/profile`, label: 'Profile' },
];
