const base = '/advising-student';
export default [
  { to: base, label: 'Home', end: true },
  { to: `${base}/schedule`, label: 'My schedule' },
  { to: `${base}/courses`, label: 'Registered courses' },
  { to: `${base}/history`, label: 'Academic history' },
  { to: `${base}/transcript`, label: 'Transcript' },
  { to: `${base}/graduation-plan`, label: 'Graduation plan', icon: 'advisor' },
  { to: `${base}/preferences`, label: 'Preferences' },
  { to: `${base}/wallet`, label: 'Wallet' },
  { to: `${base}/extra-hours`, label: 'Extra hours', icon: 'add' },
  { to: `${base}/slot-changes`, label: 'Slot-change requests', icon: 'swap' },
  { to: `${base}/notifications`, label: 'Notifications' },
  { to: `${base}/profile`, label: 'Profile' },
];
