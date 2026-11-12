const formatDatabaseError = require('../src/utils/formatDatabaseError');

test.each([
  { name: 'MongoServerError', code: 13, message: 'not authorized on test to execute command' },
  { name: 'MongoServerError', code: 8000, message: 'user is not allowed to do action [remove] on [test.users]' },
])('explains insufficient database permissions ($code)', (error) => {
  const output = formatDatabaseError(error);
  expect(output).toContain(error.message);
  expect(output).toContain(`code ${error.code}`);
  expect(output).toContain('readWrite role on the target database');
});

test('preserves duplicate-key details without suggesting a permissions change', () => {
  const output = formatDatabaseError({
    name: 'MongoServerError', code: 11000,
    message: 'E11000 duplicate key error collection: test.terms index: academicYear_1_name_1',
  });
  expect(output).toContain('academicYear_1_name_1');
  expect(output).not.toContain('readWrite');
});

test.each(['mongodb', 'mongodb+srv'])('redacts %s connection strings in error output', (scheme) => {
  const uri = `${scheme}://demo:private%40password@cluster.example/test?appName=demo`;
  const output = formatDatabaseError(new Error(`Connection failed for ${uri}`));
  expect(output).toContain('Connection failed for [MongoDB URI redacted]');
  expect(output).not.toContain('private');
  expect(output).not.toContain('cluster.example');
});

test('successful connection logs the selected database without credentials', async () => {
  const mongoose = require('mongoose');
  const connectDB = require('../src/config/db');
  const previousUri = process.env.MONGO_URI;
  process.env.MONGO_URI = 'mongodb+srv://demo:private-password@cluster.example/test';
  const connect = jest.spyOn(mongoose, 'connect').mockResolvedValue(mongoose);
  const log = jest.spyOn(console, 'log').mockImplementation(() => {});
  const previousDatabaseName = mongoose.connection.name;
  mongoose.connection.name = 'test';
  try {
    await connectDB();
    expect(connect).toHaveBeenCalledWith(process.env.MONGO_URI);
    expect(log).toHaveBeenCalledWith('MongoDB connected (database: test)');
    expect(JSON.stringify(log.mock.calls)).not.toContain('private-password');
  } finally {
    mongoose.connection.name = previousDatabaseName;
    if (previousUri === undefined) delete process.env.MONGO_URI;
    else process.env.MONGO_URI = previousUri;
    jest.restoreAllMocks();
  }
});
