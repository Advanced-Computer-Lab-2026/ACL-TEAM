const crypto = require('crypto');
const CalendarOperationLock = require('../models/CalendarOperationLock');

const LEASE_MS = 120000;
const busy = () => Object.assign(new Error('Another calendar operation is running. Please try again shortly.'), { status: 409 });

// A database lease works across server processes, and expires after a crash.
async function withCalendarLock(student, work) {
  // Wait for the unique student index before relying on duplicate-key exclusion.
  await CalendarOperationLock.init();
  const owner = crypto.randomUUID();
  const now = new Date();
  try {
    await CalendarOperationLock.findOneAndUpdate(
      { student, expiresAt: { $lte: now } },
      { $set: { owner, expiresAt: new Date(now.getTime() + LEASE_MS) } },
      { upsert: true },
    );
  } catch (error) {
    if (error.code === 11000) throw busy();
    throw error;
  }
  const operation = {
    async renew() {
      const result = await CalendarOperationLock.updateOne(
        { student, owner, expiresAt: { $gt: new Date() } },
        { $set: { expiresAt: new Date(Date.now() + LEASE_MS) } },
      );
      if (result.matchedCount !== 1) throw busy();
    },
  };
  try {
    return await work(operation);
  } finally {
    // A release failure must not hide the actual operation result. TTL recovers it.
    await CalendarOperationLock.deleteOne({ student, owner }).catch(() => {});
  }
}

module.exports = { withCalendarLock };
