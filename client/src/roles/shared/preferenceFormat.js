// Shared by the student's preferences page (req 57) and the advisor/coordinator view (req 58)
export const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
export const GROUP_TYPES = ['lecture', 'tutorial', 'lab'];
export const DAY_TYPES = ['preferredDay', 'avoidedDay', 'dayOff'];
export const TIME_TYPES = ['preferredTime', 'avoidedTime'];

export const TYPE_LABELS = {
  preferredDay: 'Preferred day',
  avoidedDay: 'Avoided day',
  dayOff: 'Desired day off',
  preferredTime: 'Preferred time range',
  avoidedTime: 'Avoided time range',
  preferredGroup: 'Preferred group',
};

export function describePreference(item) {
  if (DAY_TYPES.includes(item.type)) return item.day;
  if (TIME_TYPES.includes(item.type)) {
    return `${item.start} to ${item.end}${item.day ? ` on ${item.day}` : ' (any day)'}`;
  }
  const course = item.courseCode ? `${item.courseCode} ` : '';
  const kind = item.groupType ? `${item.groupType} ` : '';
  return `${course}${kind}group ${item.groupNumber}`.trim();
}