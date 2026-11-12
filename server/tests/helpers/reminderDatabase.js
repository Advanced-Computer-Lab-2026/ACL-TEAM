const fs = require('node:fs/promises');
const path = require('node:path');
const { MongoMemoryServer, MongoMemoryReplSet } = require('mongodb-memory-server');

// Keep disposable databases on the project drive, with an owned directory per run.
module.exports = async function createReminderDatabase({ replicaSet = false } = {}) {
  const root = path.resolve(__dirname, '../../node_modules/.cache/advising-reminder-databases');
  await fs.mkdir(root, { recursive: true });
  const dbPath = await fs.mkdtemp(path.join(root, 'run-'));
  const removeOwnedDirectory = async () => {
    if (path.dirname(path.resolve(dbPath)) !== root) throw new Error('Unexpected test database path');
    await fs.rm(dbPath, { recursive: true });
  };
  let mongo;
  try { mongo = replicaSet
    ? await MongoMemoryReplSet.create({ replSet: { count: 1 }, instanceOpts: [{ dbPath }] })
    : await MongoMemoryServer.create({ instance: { dbPath } }); }
  catch (error) { await removeOwnedDirectory(); throw error; }
  return {
    getUri: () => mongo.getUri(),
    stop: async () => { await mongo.stop(); await removeOwnedDirectory(); },
  };
};
