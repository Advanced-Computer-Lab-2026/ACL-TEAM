const base = '/advising-student';
export default [
  { to: base, label: 'Home', end: true },
  { to: `${base}/schedule`, label: 'My schedule' },
  { to: `${base}/courses`, label: 'Registered courses' },
  { to: `${base}/history`, label: 'Academic history' },
  { to: `${base}/transcript`, label: 'Transcript' },
  { to: `${base}/gpa-planner`, label: 'GPA planner', icon: 'chart' },
  { to: `${base}/roadmap`, label: 'Graduation roadmap', icon: 'map' },
  { to: `${base}/graduation-plan`, label: 'Graduation plan', icon: 'advisor' },
  { to: `${base}/plan-comparison`, label: 'Plan comparison', icon: 'templates' },
  { to: `${base}/preferences`, label: 'Preferences' },
  { to: `${base}/wallet`, label: 'Wallet' },
  { to: `${base}/extra-hours`, label: 'Extra hours', icon: 'add' },
  { to: `${base}/slot-changes`, label: 'Slot-change requests', icon: 'swap' },
];
