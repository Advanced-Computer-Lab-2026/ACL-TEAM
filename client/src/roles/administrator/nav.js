const base = '/administrator';
export default [
  { to: base, label: 'Home', end: true },
  { to: `${base}/students`, label: 'Students' },
  { to: `${base}/accounts`, label: 'Accounts', icon: 'preferences' },
  { to: `${base}/schedule-history`, label: 'Schedule history', icon: 'history' },
  { to: `${base}/terms`, label: 'Academic terms' },
  { to: `${base}/courses`, label: 'Course catalogue' },
  { to: `${base}/offerings`, label: 'Course offerings' },
  { to: `${base}/demand-planner`, label: 'Demand planner', icon: 'chart' },
  { to: `${base}/financial-records`, label: 'Financial records', icon: 'wallet' },
  { to: `${base}/workflow-report`, label: 'Workflow report', icon: 'eye' },
  { to: `${base}/login-activity`, label: 'Login activity', icon: 'clock' },
];
