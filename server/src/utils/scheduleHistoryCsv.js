const HEADER = ['Student ID', 'Student name', 'Action', 'Schedule version', 'Staff full name',
  'Staff GUC email', 'Staff role', 'Date and time (UTC)', 'Reopening reason', 'Record source'];

function csvRow(values) {
  return values.map((value) => {
    let text = String(value ?? '');
    // Keep exported names/reasons as text when opened in spreadsheet applications.
    if (/^\s*[=+\-@]/u.test(text)) text = `'${text}`;
    return `"${text.replace(/"/g, '""')}"`;
  }).join(',') + '\r\n';
}

function entryRow(entry) {
  return csvRow([
    entry.studentId || 'ID not recorded', entry.studentName || 'Student',
    entry.action === 'processed' ? 'Processed' : 'Reopened',
    entry.scheduleVersion || 'Version not recorded',
    entry.staff?.fullName || 'Staff details unavailable', entry.staff?.email || 'Email not recorded',
    entry.staff?.role || 'Role not recorded', new Date(entry.occurredAt).toISOString(),
    entry.action === 'reopened' ? entry.reason || 'Reason not recorded in earlier event' : 'Not applicable',
    entry.legacy ? 'Earlier record; current account details' : 'Recorded at action time',
  ]);
}

// Wait for backpressure or a disconnected client without leaving listeners behind.
async function write(res, text) {
  if (res.destroyed) return;
  if (!res.write(text)) await new Promise((resolve) => {
    const finish = () => { res.off('drain', finish); res.off('close', finish); resolve(); };
    res.once('drain', finish); res.once('close', finish);
  });
}

async function streamHistoryCsv(res, cursor, filename) {
  try {
    // Start the query before committing download headers so initial DB errors
    // can still return the normal JSON error response.
    let entry = await cursor.next();
    res.set({ 'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filename}"`, 'Cache-Control': 'no-store' });
    await write(res, '\uFEFF' + csvRow(HEADER));
    while (entry && !res.destroyed) {
      await write(res, entryRow(entry));
      if (!res.destroyed) entry = await cursor.next();
    }
    if (!res.destroyed) res.end();
  } finally {
    await cursor.close();
  }
}

module.exports = streamHistoryCsv;
