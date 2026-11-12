const base = '/advisor';
export default [
  { to: base, label: 'Home', end: true },
  { to: `${base}/students`, label: 'Advising students' },
  { to: `${base}/slot-changes`, label: 'Slot-change requests' },
  { to: `${base}/notifications`, label: 'Notifications' },
  { to: `${base}/profile`, label: 'Profile' },
];
