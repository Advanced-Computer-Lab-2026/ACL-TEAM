// A course with 4 lecture (or tutorial, lab) hours meets twice a week, so every group needs two
// slots of that type: catalogue contact hours use two academic hours per timetable session.
// Works out the sessions a term's offerings are missing and places each one in a free cell of
// the cohort's timetable for that group, so the added session clashes with nothing.

const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const TIMES = [['08:15', '09:45'], ['10:00', '11:30'], ['11:45', '13:15'], ['13:45', '15:15'], ['15:45', '17:15']];
const TYPES = ['Lecture', 'Tutorial', 'Lab'];

const overlaps = (a, b) => a.day === b.day && a.startTime < b.endTime && b.startTime < a.endTime;
const sessionsNeeded = (course, type) => Math.ceil(Number(course?.[`${type.toLowerCase()}Hours`] || 0) / 2);

// offerings: [{ course, eligibleGroups: [{ major, semester }], slots: [...] }] of one term.
// courses: catalogue courses (with _id and lecture/tutorial/lab hours).
// Returns [{ offering, slot }] - the caller adds each slot to its offering.
function missingSessions(offerings, courses) {
  const courseById = new Map(courses.map((course) => [String(course._id), course]));
  // Everything already timetabled for one cohort and group number.
  const taken = new Map();
  const cohortKeys = (offering, groupNumber) => (offering.eligibleGroups?.length ? offering.eligibleGroups : [{ major: '-', semester: 0 }])
    .map((group) => `${group.major}:${group.semester}:${groupNumber}`);
  const occupy = (offering, slot) => {
    for (const key of cohortKeys(offering, slot.groupNumber)) {
      if (!taken.has(key)) taken.set(key, []);
      taken.get(key).push(slot);
    }
  };
  for (const offering of offerings) for (const slot of offering.slots || []) occupy(offering, slot);

  const additions = [];
  for (const offering of offerings) {
    const course = courseById.get(String(offering.course?._id || offering.course));
    if (!course) continue;
    for (const type of TYPES) {
      const needed = sessionsNeeded(course, type);
      if (needed < 2) continue;
      const groups = [...new Set((offering.slots || []).filter((slot) => slot.type === type).map((slot) => slot.groupNumber))];
      for (const groupNumber of groups) {
        const existing = offering.slots.filter((slot) => slot.type === type && slot.groupNumber === groupNumber);
        for (let have = existing.length; have < needed; have += 1) {
          const busy = cohortKeys(offering, groupNumber).flatMap((key) => taken.get(key) || []);
          let cell = null;
          for (const day of DAYS) {
            for (const [startTime, endTime] of TIMES) {
              if (!cell && !busy.some((slot) => overlaps(slot, { day, startTime, endTime }))) cell = { day, startTime, endTime };
            }
          }
          if (!cell) break; // the group's week is full; the draft validation reports the gap
          const slot = { type, groupNumber, ...cell, room: existing[0].room, maxCapacity: existing[0].maxCapacity, assignedCount: 0 };
          occupy(offering, slot);
          additions.push({ offering, slot, siblingId: existing[0]._id });
        }
      }
    }
  }
  return additions;
}

module.exports = { missingSessions, sessionsNeeded, DAYS, TIMES, overlaps };
