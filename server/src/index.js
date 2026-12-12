require('dotenv').config();

const app = require('./app');
const connectDB = require('./config/db');
const { startAdvisingReminderScheduler } = require('./services/advisingReminderService');
const { startTurnaroundEscalationScheduler } = require('./services/turnaroundService');

process.env.JWT_SECRET = (process.env.JWT_SECRET || 'supersecretjwtkey_acl2026_dev').trim();
process.env.MONGO_URI = (process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/acl-team').trim();

const PORT = process.env.PORT || 5000;

connectDB().then(() => {
  startAdvisingReminderScheduler();
  startTurnaroundEscalationScheduler();
  app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
});
