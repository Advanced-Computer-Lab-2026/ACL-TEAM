const base = '/coordinator';
export default [
  { to: base, label: 'Home', end: true },
  { to: `${base}/pending-work`, label: 'Pending work', icon: 'history' },
  { to: `${base}/students`, label: 'Students' },
  { to: `${base}/schedule-history`, label: 'Schedule history', icon: 'history' },
  { to: `${base}/mandatory-course-removal-requests`, label: 'Mandatory removals' },
  { to: `${base}/advisors`, label: 'Advisors' },
  { to: `${base}/templates`, label: 'Schedule templates' },
  { to: `${base}/financial-records`, label: 'Financial records', icon: 'wallet' },
  { to: `${base}/slot-changes`, label: 'Slot-change requests' },
  { to: `${base}/notifications`, label: 'Notifications' },
  { to: `${base}/profile`, label: 'Profile' },
];
