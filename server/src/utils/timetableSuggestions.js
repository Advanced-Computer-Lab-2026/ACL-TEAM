const { overlaps } = require('./requestScheduleRules');

// Smart draft builder: clash-free timetable options for the courses already in an advising
// student's draft, ranked by how many of the student's scheduling preferences each one meets.
// Pure functions: the controller loads the draft, the offerings and the preferences.

const TYPES = ['Lecture', 'Tutorial', 'Lab'];
const DAY_ORDER = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const MAX_OPTIONS = 3;
const BEAM_WIDTH = 250;
const SEARCH_NODE_LIMIT = 150000;

const minutes = (time) => { const [h, m] = String(time).split(':').map(Number); return h * 60 + m; };
const sameText = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
const byTime = (a, b) => DAY_ORDER.indexOf(a.day) - DAY_ORDER.indexOf(b.day)
  || a.startTime.localeCompare(b.startTime) || String(a.courseCode).localeCompare(String(b.courseCode));

// Same rule as the draft validation: catalogue contact hours use two academic hours per session,
// and a session type is required when the course has hours of it or the offering has slots of it.
function sessionsNeeded(course, type, slots) {
  const hours = Number(course?.[`${type.toLowerCase()}Hours`] || 0);
  const required = hours > 0 || slots.some((slot) => slot.type === type);
  return required ? Math.max(1, Math.ceil(hours / 2)) : 0;
}

// One decision per course and session type: which group the student attends.
// A group is offered only when it has every session the course needs, none of them overlap,
// and each still has a free seat (or is already held by this draft).
function buildComponents(draftCourses, courseByCode, offeringByCourse) {
  const components = [];
  const problems = [];
  for (const entry of draftCourses) {
    const code = entry.courseCode;
    const course = courseByCode.get(code);
    const offering = course && offeringByCourse.get(String(course._id));
    if (!course || !offering || !offering.published) {
      problems.push({ courseCode: code, message: `${code} has no published offering in the draft term.` });
      continue;
    }
    const slots = offering.slots || [];
    const held = new Set((entry.assignedSlots || []).map(String));
    for (const type of TYPES) {
      const needed = sessionsNeeded(course, type, slots);
      if (!needed) continue;
      const ofType = slots.filter((slot) => slot.type === type);
      const groups = [...new Set(ofType.map((slot) => slot.groupNumber))].sort((a, b) => a - b);
      const choices = [];
      let full = 0;
      for (const groupNumber of groups) {
        const sessions = ofType.filter((slot) => slot.groupNumber === groupNumber);
        if (sessions.length < needed) continue;
        if (sessions.some((a, i) => sessions.slice(i + 1).some((b) => overlaps(a, b)))) continue;
        const free = sessions.every((slot) => held.has(String(slot._id)) || Number(slot.assignedCount || 0) < Number(slot.maxCapacity));
        if (!free) { full += 1; continue; }
        choices.push({
          groupNumber,
          sessions: sessions.map((slot) => ({
            id: String(slot._id), courseCode: code, type, groupNumber, day: slot.day,
            startTime: slot.startTime, endTime: slot.endTime, room: slot.room,
          })),
        });
      }
      if (!choices.length) {
        const label = type.toLowerCase();
        problems.push({
          courseCode: code,
          message: !ofType.length ? `${code} has no ${label} slot this term.`
            : full ? `Every ${label} group of ${code} is full.`
              : `No ${label} group of ${code} has all ${needed} required sessions.`,
        });
        continue;
      }
      components.push({ courseCode: code, type, choices });
    }
  }
  return { components, problems };
}

// Checks each preference against a set of sessions. Order is the student's priority order.
// With final = false only violations that can no longer be undone are reported as unmet, so a
// partly built timetable is not punished for a preferred day it may still reach.
function evaluatePreferences(items, sessions, final = true) {
  return (items || []).map((item, index) => {
    const onDay = (list) => (item.day ? list.filter((session) => session.day === item.day) : list);
    let met = true;
    if (item.type === 'preferredDay') {
      met = final ? sessions.some((session) => session.day === item.day) : true;
    } else if (item.type === 'avoidedDay' || item.type === 'dayOff') {
      met = !sessions.some((session) => session.day === item.day);
    } else if (item.type === 'preferredTime') {
      // Met when every class (on that day, if one is named) falls inside the preferred hours.
      met = onDay(sessions).every((session) => minutes(session.startTime) >= minutes(item.start) && minutes(session.endTime) <= minutes(item.end));
    } else if (item.type === 'avoidedTime') {
      met = !onDay(sessions).some((session) => minutes(session.startTime) < minutes(item.end) && minutes(item.start) < minutes(session.endTime));
    } else if (item.type === 'preferredGroup') {
      const relevant = sessions.filter((session) => (!item.courseCode || sameText(session.courseCode, item.courseCode))
        && (!item.groupType || sameText(session.type, item.groupType)));
      const matches = relevant.every((session) => Number(session.groupNumber) === Number(item.groupNumber));
      met = final ? relevant.length > 0 && matches : matches;
    } else {
      met = false;
    }
    return { index, type: item.type, met };
  });
}

// Lower is better: unmet preferences first (earlier ones weigh more), then a more compact week.
function cost(items, sessions, final) {
  const results = evaluatePreferences(items, sessions, final);
  const total = results.length;
  const unmet = results.filter((result) => !result.met);
  const weighted = unmet.reduce((sum, result) => sum + (total - result.index), 0);
  const byDay = new Map();
  for (const session of sessions) {
    if (!byDay.has(session.day)) byDay.set(session.day, []);
    byDay.get(session.day).push(session);
  }
  let idle = 0;
  for (const list of byDay.values()) {
    const start = Math.min(...list.map((session) => minutes(session.startTime)));
    const end = Math.max(...list.map((session) => minutes(session.endTime)));
    idle += (end - start) - list.reduce((sum, session) => sum + minutes(session.endTime) - minutes(session.startTime), 0);
  }
  return { unmet: unmet.length, weighted, days: byDay.size, idle, results };
}
const compareCost = (a, b) => a.unmet - b.unmet || a.weighted - b.weighted || a.days - b.days || a.idle - b.idle;

const clashes = (sessions, chosen) => sessions.some((session) => chosen.some((other) => overlaps(session, other)));
const keyOf = (picks) => picks.map((pick) => `${pick.courseCode}:${pick.type}:${pick.groupNumber}`).sort().join('|');

// Keeps the best few complete timetables seen so far, without duplicates.
function bestList(items, size) {
  const kept = []; // { picks, cost, key }
  return {
    kept,
    offer(picks) {
      const key = keyOf(picks);
      if (kept.some((entry) => entry.key === key)) return;
      const sessions = picks.flatMap((pick) => pick.sessions);
      const entry = { picks, key, cost: cost(items, sessions, true) };
      kept.push(entry);
      kept.sort((a, b) => compareCost(a.cost, b.cost) || a.key.localeCompare(b.key));
      if (kept.length > size) kept.length = size;
    },
  };
}

// First every clash-free timetable is tried, so the options are the true best ones. Only when
// there are too many combinations to try does a beam search take over: it keeps the most
// promising partial timetables at each step, so the result is then a good one, not a proven best.
function findTimetables(components, items) {
  const ordered = [...components].sort((a, b) => a.choices.length - b.choices.length
    || a.courseCode.localeCompare(b.courseCode) || TYPES.indexOf(a.type) - TYPES.indexOf(b.type));
  const best = bestList(items, MAX_OPTIONS);
  if (!ordered.length) return { timetables: [], truncated: false };

  let nodes = 0;
  let truncated = false;
  const picks = [];
  const sessions = [];
  const visit = (index) => {
    if (truncated) return;
    if (nodes >= SEARCH_NODE_LIMIT) { truncated = true; return; }
    nodes += 1;
    if (index === ordered.length) { best.offer([...picks]); return; }
    const component = ordered[index];
    for (const choice of component.choices) {
      if (clashes(choice.sessions, sessions)) continue;
      picks.push({ courseCode: component.courseCode, type: component.type, groupNumber: choice.groupNumber, sessions: choice.sessions });
      sessions.push(...choice.sessions);
      visit(index + 1);
      sessions.length -= choice.sessions.length;
      picks.pop();
    }
  };
  visit(0);

  if (truncated) {
    let beam = [{ picks: [], sessions: [] }];
    for (const component of ordered) {
      const next = [];
      for (const state of beam) {
        for (const choice of component.choices) {
          if (clashes(choice.sessions, state.sessions)) continue;
          const all = [...state.sessions, ...choice.sessions];
          next.push({
            picks: [...state.picks, { courseCode: component.courseCode, type: component.type, groupNumber: choice.groupNumber, sessions: choice.sessions }],
            sessions: all,
            cost: cost(items, all, false),
          });
        }
      }
      next.sort((a, b) => compareCost(a.cost, b.cost));
      beam = next.slice(0, BEAM_WIDTH);
      if (!beam.length) break;
    }
    for (const state of beam) best.offer(state.picks);
  }
  return { timetables: best.kept.map((entry) => entry.picks), truncated };
}

// draftCourses: the draft's course entries; courseByCode / offeringByCourse: the draft term's
// catalogue courses and offerings; preferenceItems: the student's preferences in priority order.
function suggestTimetables({ draftCourses = [], courseByCode, offeringByCourse, preferenceItems = [] }) {
  const items = preferenceItems || [];
  if (!draftCourses.length) {
    return { options: [], problems: [], totalPreferences: items.length, truncated: false, message: 'Add courses to the draft before asking for a timetable.' };
  }
  const { components, problems } = buildComponents(draftCourses, courseByCode, offeringByCourse);
  if (problems.length) {
    return { options: [], problems, totalPreferences: items.length, truncated: false, message: 'Some courses cannot be timetabled yet. Resolve them and try again.' };
  }
  const { timetables, truncated } = findTimetables(components, items);
  const ranked = timetables
    .map((picks) => {
      const sessions = picks.flatMap((pick) => pick.sessions).sort(byTime);
      return { picks, sessions, cost: cost(items, sessions, true) };
    })
    .sort((a, b) => compareCost(a.cost, b.cost) || keyOf(a.picks).localeCompare(keyOf(b.picks)))
    .slice(0, MAX_OPTIONS);

  const options = ranked.map(({ sessions, cost: result }, position) => {
    const metCount = result.results.filter((entry) => entry.met).length;
    return {
      id: position + 1,
      label: `Option ${position + 1}`,
      metCount,
      totalPreferences: items.length,
      summary: items.length ? `Meets ${metCount} of ${items.length} preference${items.length === 1 ? '' : 's'}` : 'No preferences submitted',
      preferences: result.results.map((entry) => ({ ...entry, item: items[entry.index] })),
      days: DAY_ORDER.filter((day) => sessions.some((session) => session.day === day)),
      assignments: draftCourses.map((entry) => ({
        courseCode: entry.courseCode,
        slotIds: sessions.filter((session) => session.courseCode === entry.courseCode).map((session) => session.id),
      })),
      sessions,
    };
  });
  let message = '';
  if (!options.length) {
    message = truncated
      ? 'No clash-free timetable was found within the search limit. Assign the groups by hand or change the courses.'
      : 'No clash-free timetable exists for these courses with the seats that are left. Change a course or ask for another group.';
  } else if (options.length < MAX_OPTIONS) {
    message = `Only ${options.length} clash-free timetable${options.length === 1 ? ' exists' : 's exist'} for these courses.`;
  }
  return { options, problems: [], totalPreferences: items.length, truncated, message };
}

module.exports = { suggestTimetables, evaluatePreferences, buildComponents, sessionsNeeded, MAX_OPTIONS };
