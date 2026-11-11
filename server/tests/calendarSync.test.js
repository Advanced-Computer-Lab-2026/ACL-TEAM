const CalendarConnection = require('../src/models/CalendarConnection');
const { calendarRequest } = require('../src/services/googleCalendarApi');
const { buildScheduleEvents, syncSchedule } = require('../src/services/calendarScheduleService');
jest.mock('../src/models/CalendarConnection', () => ({ updateOne: jest.fn() }));
jest.mock('../src/services/googleCalendarApi', () => ({ calendarRequest: jest.fn() }));

const term = { _id: 'term1', name: 'Winter', academicYear: '2026/2027', teachingStart: '2026-10-01', teachingEnd: '2027-01-31' };
const events = buildScheduleEvents('student1', term, [{ assignedSlots: ['slot1'], offering: {
  _id: 'offering1', term: 'term1', course: { code: 'CSEN 701', name: 'Embedded Systems' },
  slots: [{ _id: 'slot1', type: 'Lecture', day: 'Saturday', startTime: '08:15', endTime: '09:45', room: 'C7' }],
} }]);
const fail = (status) => Object.assign(new Error('Google request failed'), { status: 502, upstreamStatus: status });
let connection;
let operation;
let remote;
let fakeGoogle;
beforeEach(() => {
  jest.clearAllMocks();
  connection = { _id: 'connection1', student: 'student1', calendarId: 'calendar1' };
  operation = { renew: jest.fn().mockResolvedValue() };
  remote = new Map();
  CalendarConnection.updateOne.mockResolvedValue({ matchedCount: 1 });
  fakeGoogle = async (_connection, _operation, path, options = {}) => {
    const url = new URL(`https://google.test${path}`);
    const segments = url.pathname.split('/');
    const method = options.method || 'GET';
    if (url.pathname === '/calendars' && method === 'POST') return { id: 'new-calendar' };
    if (segments.length === 3 && method === 'GET') return { id: segments[2] };
    if (segments[3] === 'events' && segments.length === 4) {
      if (method === 'GET') return { items: [...remote.values()] };
      if (remote.has(options.body.id)) throw fail(409);
      remote.set(options.body.id, structuredClone(options.body));
      return options.body;
    }
    const id = segments[4];
    if (!remote.has(id)) throw fail(404);
    if (method === 'GET') return remote.get(id);
    if (method === 'PUT') { remote.set(id, { ...structuredClone(options.body), id }); return remote.get(id); }
    if (method === 'DELETE') { remote.delete(id); return null; }
    throw new Error('Unexpected mock Google request');
  };
  calendarRequest.mockImplementation((...args) => fakeGoogle(...args));
});

test('first sync creates a recurring series and repeat sync updates without duplicates', async () => {
  expect(await syncSchedule(connection, operation, { term, events })).toMatchObject({ created: 1, updated: 0, eventCount: 1 });
  expect(await syncSchedule(connection, operation, { term, events })).toMatchObject({ created: 0, updated: 1, eventCount: 1 });
  expect(remote.size).toBe(1);
  expect(CalendarConnection.updateOne).toHaveBeenLastCalledWith({ _id: 'connection1' }, { $set: {
    lastSyncedAt: expect.any(Date), lastSyncedTerm: 'term1', syncedEventCount: 1,
  } });
});

test('room and time changes update the existing series', async () => {
  await syncSchedule(connection, operation, { term, events });
  const changed = structuredClone(events);
  changed[0].location = 'D4';
  changed[0].start.dateTime = '2026-10-03T08:30:00+03:00';
  await syncSchedule(connection, operation, { term, events: changed });
  expect(remote.get(events[0].id)).toMatchObject({ location: 'D4', start: { dateTime: changed[0].start.dateTime } });
  expect(remote.size).toBe(1);
});

test('removes obsolete owned sessions while preserving personal events and other terms', async () => {
  await syncSchedule(connection, operation, { term, events });
  remote.set('personal', { id: 'personal', summary: 'Personal appointment' });
  const history = structuredClone(events[0]);
  history.id = 'history'; history.extendedProperties.private.gucTerm = 'old-term';
  remote.set(history.id, history);
  const result = await syncSchedule(connection, operation, { term, events: [] });
  expect(result.removed).toBe(1);
  expect([...remote.keys()]).toEqual(['personal', 'history']);
});

test('creates a dedicated university calendar in Africa/Cairo and saves its ID first', async () => {
  connection.calendarId = null;
  await syncSchedule(connection, operation, { term, events });
  const create = calendarRequest.mock.calls.find((call) => call[2] === '/calendars');
  expect(create[3].body.timeZone).toBe('Africa/Cairo');
  expect(CalendarConnection.updateOne).toHaveBeenNthCalledWith(1, { _id: 'connection1' }, { $set: { calendarId: 'new-calendar' } });
  expect(connection.calendarId).toBe('new-calendar');
});

test('recreates a calendar deleted in Google', async () => {
  calendarRequest.mockImplementation(async (...args) => {
    if (args[2] === '/calendars/calendar1') throw fail(404);
    return fakeGoogle(...args);
  });
  await syncSchedule(connection, operation, { term, events });
  expect(connection.calendarId).toBe('new-calendar');
});

test('partial write failures preserve old events and do not advance successful-sync metadata', async () => {
  remote.set('old', { ...structuredClone(events[0]), id: 'old' });
  // Use a different slot key so this is obsolete rather than an update target.
  remote.get('old').extendedProperties.private.gucSlot = 'obsolete';
  calendarRequest.mockImplementation(async (...args) => {
    if (args[3]?.method === 'POST') throw fail(503);
    return fakeGoogle(...args);
  });
  await expect(syncSchedule(connection, operation, { term, events })).rejects.toThrow();
  expect(remote.has('old')).toBe(true);
  expect(CalendarConnection.updateOne).not.toHaveBeenCalled();
});

test('a lost successful insert response is recoverable without duplicate events', async () => {
  let loseResponse = true;
  calendarRequest.mockImplementation(async (...args) => {
    const result = await fakeGoogle(...args);
    if (args[3]?.method === 'POST' && loseResponse) { loseResponse = false; throw fail(502); }
    return result;
  });
  await expect(syncSchedule(connection, operation, { term, events })).rejects.toThrow();
  expect(remote.size).toBe(1);
  await syncSchedule(connection, operation, { term, events });
  expect(remote.size).toBe(1);
});

test('insert conflicts recover an owned event missing from the list response', async () => {
  remote.set(events[0].id, structuredClone(events[0]));
  calendarRequest.mockImplementation(async (...args) => {
    if (args[2].includes('/events?')) return { items: [] };
    return fakeGoogle(...args);
  });
  expect(await syncSchedule(connection, operation, { term, events })).toMatchObject({ updated: 1 });
  expect(remote.size).toBe(1);
});

test('never overwrites a foreign event on an ID collision', async () => {
  remote.set(events[0].id, { id: events[0].id, summary: 'personal' });
  await expect(syncSchedule(connection, operation, { term, events })).rejects.toMatchObject({ status: 409 });
  expect(remote.get(events[0].id).summary).toBe('personal');
});

test('recreates a manually cancelled event and reuses the replacement on later syncs', async () => {
  remote.set(events[0].id, { id: events[0].id, status: 'cancelled', etag: 'deleted-v1' });
  expect(await syncSchedule(connection, operation, { term, events })).toMatchObject({ created: 1 });
  expect(remote.size).toBe(2); // One tombstone and one live series.
  expect(await syncSchedule(connection, operation, { term, events })).toMatchObject({ updated: 1 });
  expect(remote.size).toBe(2);
});

test('reads all remote event pages before removing obsolete sessions', async () => {
  const old = { ...structuredClone(events[0]), id: 'old' };
  old.extendedProperties.private.gucSlot = 'old-slot';
  remote.set('old', old);
  calendarRequest.mockImplementation(async (...args) => {
    if (args[2].includes('/events?')) {
      return new URL(`https://google.test${args[2]}`).searchParams.has('pageToken')
        ? { items: [old] } : { items: [], nextPageToken: 'second-page' };
    }
    return fakeGoogle(...args);
  });
  expect(await syncSchedule(connection, operation, { term, events })).toMatchObject({ created: 1, removed: 1 });
  expect(remote.has('old')).toBe(false);
});

test('repeated page tokens fail safely before writes', async () => {
  calendarRequest.mockImplementation(async (...args) => args[2].includes('/events?')
    ? { items: [], nextPageToken: 'same-page' } : fakeGoogle(...args));
  await expect(syncSchedule(connection, operation, { term, events })).rejects.toMatchObject({ status: 502 });
  expect(remote.size).toBe(0);
});
