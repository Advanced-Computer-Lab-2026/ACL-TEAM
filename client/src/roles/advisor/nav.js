const base = '/advisor';
export default [
  { to: base, label: 'Home', end: true },
  { to: `${base}/students`, label: 'Advising students' },
  { to: `${base}/assigned-summary`, label: 'Assigned summary', icon: 'check' },
  { to: `${base}/probation-watch`, label: 'Probation watch', icon: 'alert' },
  { to: `${base}/slot-changes`, label: 'Slot-change requests', icon: 'swap' },
  { to: `${base}/extra-hours-requests`, label: 'Extra-hours requests', icon: 'transcript' },
  { to: `${base}/graduation-plans`, label: 'Graduation plans', icon: 'advisor' },
];
