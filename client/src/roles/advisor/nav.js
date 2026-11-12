const base = '/advisor';
export default [
  { to: base, label: 'Home', end: true },
  { to: `${base}/students`, label: 'Advising students' },
  { to: `${base}/graduation-plans`, label: 'Graduation plans', icon: 'advisor' },
  { to: `${base}/notifications`, label: 'Notifications' },
  { to: `${base}/profile`, label: 'Profile' },
];
