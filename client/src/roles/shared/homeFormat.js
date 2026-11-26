// Small formatting helpers shared by the role homepages.
export { formatDate } from '../../ui';
export const show = (value) => (value === null || value === undefined || value === '' ? '—' : value);
export const standingTone = (standing) => (standing === 'Good Academic Standing' ? 'success' : 'warning');
export const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

