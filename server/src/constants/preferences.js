// Shared by the model and the controller (Req 57, 58)
const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const DAY_TYPES = ['preferredDay', 'avoidedDay', 'dayOff'];
const TIME_TYPES = ['preferredTime', 'avoidedTime'];
const TYPES = [...DAY_TYPES, ...TIME_TYPES, 'preferredGroup'];
const GROUP_TYPES = ['lecture', 'tutorial', 'lab'];

module.exports = { DAYS, DAY_TYPES, TIME_TYPES, TYPES, GROUP_TYPES, MAX_ITEMS: 30, MAX_NOTE: 500 };