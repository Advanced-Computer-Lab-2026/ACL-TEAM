const crypto = require('crypto');
const { DateTime } = require('luxon');
const Term = require('../models/Term');
const CourseRegistration = require('../models/CourseRegistration');
const AdvisingScheduleDraft = require('../models/AdvisingScheduleDraft');
const CalendarConnection = require('../models/CalendarConnection');
const { UNIVERSITY_TIME_ZONE } = require('../config/googleCalendar');
const { calendarRequest } = require('./googleCalendarApi');

const DAYS = { Monday: 1, Tuesday: 2, Wednesday: 3, Thursday: 4, Saturday: 6, Sunday: 7 };
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const invalid = (message) => Object.assign(new Error(message), { status: 409 });
const digest = (value) => crypto.createHash('sha256').update(value).digest('hex');

function teachingDate(value) {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) throw invalid('The term needs valid teaching dates before synchronization.');
  // Term forms store calendar dates at UTC midnight. Preserve those date labels,
  // then interpret the actual class times in the university's IANA timezone.
  return DateTime.fromISO(date.toISOString().slice(0, 10), { zone: UNIVERSITY_TIME_ZONE });
}

function buildScheduleEvents(studentId, term, registrations) {
  const firstDay = teachingDate(term.teachingStart);
  const lastDay = teachingDate(term.teachingEnd).endOf('day');
  if (lastDay < firstDay) throw invalid('Teaching end must not be before teaching start.');
  const until = lastDay.toUTC().toFormat("yyyyMMdd'T'HHmmss'Z'");
  const events = new Map();
  for (const registration of registrations) {
    const offering = registration.offering;
    if (!offering?.course?.code || !offering.course.name || String(offering.term) !== String(term._id)) {
      throw invalid('Some registered courses have incomplete offering data. Please contact the coordinator.');
    }
    const assigned = new Set((registration.assignedSlots || []).map(String));
    if (!assigned.size) throw invalid('Every registered course needs assigned sessions before synchronization.');
    for (const slot of offering.slots || []) {
      if (!assigned.delete(String(slot._id))) continue;
      if (!DAYS[slot.day] || !['Lecture', 'Tutorial', 'Lab'].includes(slot.type)
        || !TIME.test(slot.startTime) || !TIME.test(slot.endTime) || slot.endTime <= slot.startTime) {
        throw invalid('An assigned session has an invalid day or time. Please contact the coordinator.');
      }
      const date = firstDay.plus({ days: (DAYS[slot.day] - firstDay.weekday + 7) % 7 });
      if (date > lastDay) continue; // No occurrence of this weekday in a short period.
      const start = DateTime.fromISO(`${date.toISODate()}T${slot.startTime}:00`, { zone: UNIVERSITY_TIME_ZONE });
      const end = DateTime.fromISO(`${date.toISODate()}T${slot.endTime}:00`, { zone: UNIVERSITY_TIME_ZONE });
      if (!start.isValid || !end.isValid || start.toFormat('HH:mm') !== slot.startTime
        || end.toFormat('HH:mm') !== slot.endTime || end <= start) {
        throw invalid('A class time does not exist in the university timezone. Please contact the coordinator.');
      }
      const slotKey = `${offering._id}:${slot._id}`;
      const instructors = (offering.instructors || []).filter((value) => typeof value === 'string' && value.trim());
      events.set(slotKey, {
        id: digest(`acl-team:${studentId}:${term._id}:${slotKey}`),
        summary: `${offering.course.code} - ${offering.course.name} (${slot.type})`,
        description: [
          `Course: ${offering.course.code} - ${offering.course.name}`,
          `Slot: ${slot.type}${slot.groupNumber ? `, group ${slot.groupNumber}` : ''}`,
          `Time: ${slot.day} ${slot.startTime}-${slot.endTime} (${UNIVERSITY_TIME_ZONE})`,
          ...(slot.room ? [`Room: ${slot.room}`] : []),
          ...(instructors.length ? [`Instructor(s): ${instructors.join(', ')}`] : []),
          `Term: ${term.name} ${term.academicYear}`,
          'Synchronized from your processed university schedule.',
        ].join('\n'),
        location: slot.room || '',
        start: { dateTime: start.toISO({ suppressMilliseconds: true }), timeZone: UNIVERSITY_TIME_ZONE },
        end: { dateTime: end.toISO({ suppressMilliseconds: true }), timeZone: UNIVERSITY_TIME_ZONE },
        recurrence: [`RRULE:FREQ=WEEKLY;UNTIL=${until}`],
        extendedProperties: { private: { gucPlatform: 'acl-team', gucStudent: String(studentId),
          gucTerm: String(term._id), gucSlot: slotKey } },
      });
    }
    if (assigned.size) throw invalid('An assigned session no longer exists. Please have your schedule processed again.');
  }
  return [...events.values()];
}

async function hasProcessedSchedule(student) {
  // The advising dashboard derives status from the current draft. A reopened
  // draft must block sync even if User still carries an older Processed status.
  const draft = student.role === 'Advising Student'
    ? await AdvisingScheduleDraft.findOne({ student: student._id }).lean() : null;
  const status = draft ? draft.status : student.scheduleStatus;
  return String(status || '').trim().toLowerCase() === 'processed';
}

async function loadProcessedSchedule(student) {
  if (!await hasProcessedSchedule(student)) {
    throw invalid('Your schedule must be processed before it can be synchronized.');
  }
  const now = new Date();
  const today = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const term = await Term.findOne({ termStart: { $lte: now },
    $or: [{ termEnd: { $gte: now } }, { termEnd: today }] }).sort({ termStart: -1 }).lean();
  if (!term) throw invalid('No current academic term is available to synchronize.');
  const registrations = await CourseRegistration.find({ student: student._id,
    term: term._id, status: 'registered', academicResult: null })
    .populate({ path: 'offering', populate: { path: 'course', select: 'code name' } }).lean();
  return { term, events: buildScheduleEvents(student._id, term, registrations) };
}

const missing = (error) => [404, 410].includes(error.upstreamStatus);
function owned(event, student, term) {
  const values = event.extendedProperties?.private;
  return values?.gucPlatform === 'acl-team' && values.gucStudent === String(student) && values.gucTerm === String(term);
}

async function ensureCalendar(connection, operation) {
  if (connection.calendarId) {
    try {
      await calendarRequest(connection, operation, `/calendars/${encodeURIComponent(connection.calendarId)}`);
      return connection.calendarId;
    } catch (error) { if (!missing(error)) throw error; }
  }
  const calendar = await calendarRequest(connection, operation, '/calendars', {
    method: 'POST', body: { summary: 'GUC University Schedule',
      description: 'Teaching sessions synchronized by the university platform.', timeZone: UNIVERSITY_TIME_ZONE },
  });
  if (typeof calendar?.id !== 'string' || !calendar.id) throw Object.assign(new Error('Google did not return a calendar ID.'), { status: 502 });
  await operation.renew();
  await CalendarConnection.updateOne({ _id: connection._id }, { $set: { calendarId: calendar.id } });
  connection.calendarId = calendar.id;
  return calendar.id;
}

async function syncSchedule(connection, operation, { term, events }) {
  const calendarId = await ensureCalendar(connection, operation);
  const path = `/calendars/${encodeURIComponent(calendarId)}/events`;
  const existing = [];
  let pageToken;
  const seenPages = new Set();
  do {
    const query = new URLSearchParams({ maxResults: '2500', singleEvents: 'false', showDeleted: 'false' });
    for (const value of ['gucPlatform=acl-team', `gucStudent=${connection.student}`, `gucTerm=${term._id}`]) {
      query.append('privateExtendedProperty', value);
    }
    if (pageToken) query.set('pageToken', pageToken);
    const page = await calendarRequest(connection, operation, `${path}?${query}`);
    if (!page || (page.items !== undefined && !Array.isArray(page.items))) {
      throw Object.assign(new Error('Google returned an invalid event list.'), { status: 502 });
    }
    existing.push(...(page.items || []).filter((event) => event.id && !event.recurringEventId
      && event.status !== 'cancelled' && owned(event, connection.student, term._id)));
    pageToken = page.nextPageToken;
    if (pageToken && (typeof pageToken !== 'string' || seenPages.has(pageToken))) {
      throw Object.assign(new Error('Google returned an invalid event page.'), { status: 502 });
    }
    if (pageToken) seenPages.add(pageToken);
  } while (pageToken);

  const retained = new Set();
  let created = 0;
  let updated = 0;
  let removed = 0;
  for (const desired of events) {
    const key = desired.extendedProperties.private.gucSlot;
    const current = existing.find((event) => event.extendedProperties.private.gucSlot === key);
    const { id: baseId, ...body } = desired;
    if (current) {
      try {
        await calendarRequest(connection, operation, `${path}/${encodeURIComponent(current.id)}`, { method: 'PUT', body });
        retained.add(current.id);
        updated += 1;
        continue;
      } catch (error) { if (!missing(error)) throw error; }
    }
    let id = baseId;
    let saved = false;
    for (let attempt = 0; attempt < 3 && !saved; attempt += 1) {
      try {
        await calendarRequest(connection, operation, path, { method: 'POST', body: { ...body, id } });
        created += 1;
        saved = true;
      } catch (error) {
        if (error.upstreamStatus !== 409) throw error;
        // Deterministic IDs recover a successful insert whose response was lost.
        const remote = await calendarRequest(connection, operation, `${path}/${encodeURIComponent(id)}`);
        if (remote?.status === 'cancelled') {
          // A manually deleted Google event leaves a tombstone. Derive a new ID
          // from it so retries still use the same replacement event ID.
          id = digest(`${id}:${remote.etag || remote.updated || 'cancelled'}`);
          continue;
        }
        if (!remote || !owned(remote, connection.student, term._id)
          || remote.extendedProperties.private.gucSlot !== key) {
          throw invalid('A Google event ID conflicts with this schedule. Please try synchronizing again.');
        }
        await calendarRequest(connection, operation, `${path}/${encodeURIComponent(id)}`, { method: 'PUT', body });
        updated += 1;
        saved = true;
      }
    }
    if (!saved) throw invalid('A deleted Google event could not be recreated. Please try synchronizing again.');
    retained.add(id);
  }
  // Only remove obsolete entries after ALL desired series have been written.
  for (const event of existing) {
    if (retained.has(event.id)) continue;
    try {
      await calendarRequest(connection, operation, `${path}/${encodeURIComponent(event.id)}`, { method: 'DELETE' });
    } catch (error) { if (!missing(error)) throw error; }
    removed += 1;
  }
  const lastSyncedAt = new Date();
  await operation.renew();
  await CalendarConnection.updateOne({ _id: connection._id }, { $set: {
    lastSyncedAt, lastSyncedTerm: term._id, syncedEventCount: events.length,
  } });
  return { calendarId, timeZone: UNIVERSITY_TIME_ZONE, term: { id: term._id, name: term.name, academicYear: term.academicYear },
    eventCount: events.length, created, updated, removed, lastSyncedAt };
}

module.exports = { buildScheduleEvents, hasProcessedSchedule, loadProcessedSchedule, syncSchedule };
