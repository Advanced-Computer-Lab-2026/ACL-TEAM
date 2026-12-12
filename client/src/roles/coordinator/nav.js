const base = '/coordinator';
export default [
  { to: base, label: 'Home', end: true },
  { to: `${base}/pending-work`, label: 'Pending work', icon: 'schedule' },
  { to: `${base}/workflow-report`, label: 'Workflow report', icon: 'eye' },
  { to: `${base}/turnaround`, label: 'Request turnaround', icon: 'clock' },
  { to: `${base}/probation-watch`, label: 'Probation watch', icon: 'alert' },
  { to: `${base}/students`, label: 'Students' },
  { to: `${base}/schedule-history`, label: 'Schedule history', icon: 'history' },
  { to: `${base}/mandatory-course-removal-requests`, label: 'Mandatory removals', icon: 'courses' },
  { to: `${base}/advisors`, label: 'Advisors' },
  { to: `${base}/templates`, label: 'Schedule templates' },
  { to: `${base}/graduation-plans`, label: 'Graduation plans', icon: 'offerings' },
  { to: `${base}/extra-hours-requests`, label: 'Extra-hours requests', icon: 'transcript' },
  { to: `${base}/financial-records`, label: 'Financial records', icon: 'wallet' },
  { to: `${base}/slot-changes`, label: 'Slot-change requests', icon: 'swap' },
];
