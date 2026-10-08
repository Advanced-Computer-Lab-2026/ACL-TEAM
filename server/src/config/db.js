const mongoose = require('mongoose');

const DEFAULT_MONGO_URI = 'mongodb://127.0.0.1:27017/acl-team';

const resolveMongoUris = () => {
  const configured = (process.env.MONGO_URI || '').trim();
  const candidates = [];
  if (configured) candidates.push(configured);
  if (!configured || configured !== DEFAULT_MONGO_URI) candidates.push(DEFAULT_MONGO_URI);
  return [...new Set(candidates)];
};

const connectDB = async () => {
  let lastError;
  for (const uri of resolveMongoUris()) {
    try {
      await mongoose.connect(uri);
      if (process.env.MONGO_URI !== uri) process.env.MONGO_URI = uri;
      console.log(`MongoDB connected (${uri})`);
      return;
    } catch (err) {
      lastError = err;
      console.warn(`MongoDB connection failed for ${uri}: ${err.message}`);
    }
  }

  console.error('MongoDB connection failed:', lastError?.message || 'Unknown error');
  process.exit(1);
};

module.exports = connectDB;
