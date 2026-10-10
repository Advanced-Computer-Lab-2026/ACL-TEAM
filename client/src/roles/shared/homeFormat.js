// Small formatting helpers shared by the role homepages.
export const formatDate = (value) => (value ? new Date(value).toLocaleDateString() : '—');
export const show = (value) => (value === null || value === undefined || value === '' ? '—' : value);
export const standingTone = (standing) => (standing === 'Good Academic Standing' ? 'success' : 'warning');
export const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

// [{ field: 'Draft' }, ...] -> [['Draft', 3], ...] sorted by count, blanks labelled.
export function countBy(rows, field, blank = 'Not set') {
  const counts = new Map();
  for (const row of rows) {
    const key = row[field] || blank;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

export const newestFirst = (rows, limit = 5) =>
  [...rows].sort((a, b) => new Date(b.updatedAt || 0) - new Date(a.updatedAt || 0)).slice(0, limit);
