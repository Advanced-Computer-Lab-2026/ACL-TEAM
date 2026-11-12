const mongoose = require('mongoose');

class RequestError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
const demand = (condition, message, status = 409) => { if (!condition) throw new RequestError(status, message); };
const id = (value) => String(value?._id || value || '');
const validId = (value) => mongoose.isValidObjectId(value);
function beforeDeadline(deadline, now = new Date()) {
  if (!deadline) return false;
  const end = new Date(deadline);
  // Date-only deadlines include the full UTC calendar day.
  if (end.toISOString().endsWith('T00:00:00.000Z')) end.setUTCHours(23, 59, 59, 999);
  return now <= end;
}
const sameCodes = (a, b) => JSON.stringify([...new Set(a)].sort()) === JSON.stringify([...new Set(b)].sort());
const overlaps = (a, b) => a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime;
const publicSlot = (s) => ({ id: id(s), type: s.type, groupNumber: s.groupNumber, day: s.day,
  startTime: s.startTime, endTime: s.endTime, room: s.room });
function handleError(res, error) {
  if (error.code === 11000) return res.status(409).json({ message: 'An active request already exists. Refresh the page.' });
  if (error instanceof RequestError) return res.status(error.status).json({ message: error.message });
  console.error('Schedule request failed:', error.message);
  return res.status(500).json({ message: 'Could not update the schedule request. No partial schedule change was saved.' });
}
async function transaction(work) {
  const session = await mongoose.startSession();
  try { let result; await session.withTransaction(async () => { result = await work(session); }); return result; }
  finally { await session.endSession(); }
}
// Notification failure must not misreport an already committed schedule operation.
async function notifyAfterCommit(work) {
  try { await work(); } catch (error) { console.error('Schedule notification failed:', error.message); }
}
module.exports = { RequestError, demand, id, validId, beforeDeadline, sameCodes, overlaps,
  publicSlot, handleError, transaction, notifyAfterCommit };
