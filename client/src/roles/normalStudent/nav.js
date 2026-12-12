const base = '/normal-student';
export default [
  { to: base, label: 'Home', end: true },
  { to: `${base}/schedule`, label: 'My schedule' },
  { to: `${base}/courses`, label: 'Registered courses' },
  { to: `${base}/transcript`, label: 'Transcript', icon: 'transcript' },
  { to: `${base}/gpa-planner`, label: 'GPA planner', icon: 'chart' },
  { to: `${base}/roadmap`, label: 'Graduation roadmap', icon: 'map' },
  { to: `${base}/swap`, label: 'Swap schedule' },
];
