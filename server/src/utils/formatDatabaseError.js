// Keep actionable database errors in CLI output without exposing connection strings.
function formatDatabaseError(error) {
  const message = String(error.message || error)
    .replace(/mongodb(?:\+srv)?:\/\/[^\s]+/gi, '[MongoDB URI redacted]');
  const code = error.code == null ? '' : `, code ${error.code}`;
  const permissionHint = error.code === 13
    || /not authorized|not allowed to do action|unauthorized/i.test(message)
    ? ' Grant this database user the readWrite role on the target database, then retry.'
    : '';
  return `${error.name || 'Error'}${code}: ${message}${permissionHint}`;
}

module.exports = formatDatabaseError;
