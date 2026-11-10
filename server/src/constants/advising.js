const ADVISING_REASONS = Object.freeze([
  'Probation',
  'More than two failed courses in a season',
  'Unattended courses',
  'Undeclared CS or DMET major',
  'Transfer from another major/university',
]);

const REMOVAL_REASON_TYPES = Object.freeze([
  'First makeup eligibility',
  'Second makeup eligibility',
  'Completed more than 157 hours',
  'Restricted course pair',
]);

module.exports = { ADVISING_REASONS, REMOVAL_REASON_TYPES };
