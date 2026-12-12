// Pure rules behind the five smart planning features: timetable suggestions, term demand,
// GPA projection, graduation roadmap and request turnaround. No database is involved.
const { suggestTimetables, evaluatePreferences, sessionsNeeded, buildComponents } = require('../src/utils/timetableSuggestions');
const { buildTermDemand, seatSummary, mergeSuggestions, semesterOffset } = require('../src/utils/termDemand');
const { projectGpa, nearLine } = require('../src/utils/gpaProjection');
const { buildRoadmap, termsBetween } = require('../src/utils/graduationRoadmap');
const { collectSteps, summarizeTurnaround, durationText } = require('../src/utils/turnaround');
const { futureTerms, buildGraduationPlan } = require('../src/services/graduationPlanService');
const { overlaps } = require('../src/utils/requestScheduleRules');

let nextId = 0;
const slot = (type, groupNumber, day, startTime, endTime, over = {}) => ({
  _id: `slot${nextId += 1}`, type, groupNumber, day, startTime, endTime, room: 'H1', maxCapacity: 30, assignedCount: 0, ...over,
});

describe('Smart draft builder: timetable suggestions', () => {
  const course = (code, over = {}) => ({ _id: `id-${code}`, code, name: code, lectureHours: 2, tutorialHours: 2, labHours: 0, ...over });
  const setup = (definitions) => {
    const courseByCode = new Map();
    const offeringByCourse = new Map();
    const draftCourses = [];
    for (const { code, slots, courseOver, published = true, assignedSlots = [] } of definitions) {
      const c = course(code, courseOver);
      courseByCode.set(code, c);
      offeringByCourse.set(String(c._id), { published, slots });
      draftCourses.push({ courseCode: code, course: c._id, assignedSlots });
    }
    return { draftCourses, courseByCode, offeringByCourse };
  };
  const twoCourses = () => setup([
    { code: 'CSEN 501', slots: [
      slot('Lecture', 1, 'Saturday', '08:15', '09:45'), slot('Lecture', 2, 'Monday', '08:15', '09:45'),
      slot('Tutorial', 1, 'Saturday', '10:00', '11:30'), slot('Tutorial', 2, 'Tuesday', '10:00', '11:30'), slot('Tutorial', 3, 'Thursday', '13:30', '15:00'),
    ] },
    { code: 'CSEN 503', slots: [
      slot('Lecture', 1, 'Saturday', '08:15', '09:45'), slot('Lecture', 2, 'Sunday', '11:45', '13:15'),
      slot('Tutorial', 1, 'Monday', '08:15', '09:45'), slot('Tutorial', 2, 'Sunday', '13:30', '15:00'),
    ] },
  ]);
  const noClash = (option) => option.sessions.every((a, i) => option.sessions.slice(i + 1).every((b) => !overlaps(a, b)));

  it('returns three different clash-free options, best preference score first', () => {
    const result = suggestTimetables({ ...twoCourses(), preferenceItems: [
      { type: 'dayOff', day: 'Saturday' },
      { type: 'avoidedTime', start: '13:00', end: '18:00' },
      { type: 'preferredDay', day: 'Monday' },
    ] });
    expect(result.options).toHaveLength(3);
    expect(result.problems).toEqual([]);
    for (const option of result.options) {
      expect(noClash(option)).toBe(true);
      expect(option.totalPreferences).toBe(3);
      expect(option.summary).toBe(`Meets ${option.metCount} of 3 preferences`);
      expect(option.assignments.map((a) => a.courseCode)).toEqual(['CSEN 501', 'CSEN 503']);
      // one lecture and one tutorial per course
      expect(option.assignments.every((a) => a.slotIds.length === 2)).toBe(true);
    }
    const keys = result.options.map((o) => o.assignments.flatMap((a) => a.slotIds).sort().join(','));
    expect(new Set(keys).size).toBe(3);
    expect(result.options[0].metCount).toBeGreaterThanOrEqual(result.options[1].metCount);
    expect(result.options[1].metCount).toBeGreaterThanOrEqual(result.options[2].metCount);
    // A timetable meeting all three exists (501 L2 Mon + T2 Tue, 503 L2 Sun 11:45 + T1 Mon is a clash,
    // so the best keeps Saturday free and avoids the afternoon where it can).
    expect(result.options[0].metCount).toBeGreaterThanOrEqual(2);
    expect(result.options[0].days).not.toContain('Saturday');
  });

  it('scores with no preferences and says so', () => {
    const result = suggestTimetables({ ...twoCourses(), preferenceItems: [] });
    expect(result.options.length).toBeGreaterThan(0);
    expect(result.options[0].summary).toBe('No preferences submitted');
    expect(result.options[0].metCount).toBe(0);
  });

  it('reports when the courses cannot be timetabled without a clash', () => {
    const result = suggestTimetables({ ...setup([
      { code: 'A 1', courseOver: { tutorialHours: 0 }, slots: [slot('Lecture', 1, 'Sunday', '08:15', '09:45')] },
      { code: 'B 1', courseOver: { tutorialHours: 0 }, slots: [slot('Lecture', 1, 'Sunday', '09:00', '10:30')] },
    ]) });
    expect(result.options).toEqual([]);
    expect(result.message).toMatch(/No clash-free timetable exists/);
  });

  it('returns fewer than three options when fewer exist', () => {
    const result = suggestTimetables({ ...setup([
      { code: 'A 1', courseOver: { tutorialHours: 0 }, slots: [slot('Lecture', 1, 'Sunday', '08:15', '09:45'), slot('Lecture', 2, 'Monday', '08:15', '09:45')] },
    ]) });
    expect(result.options).toHaveLength(2);
    expect(result.message).toBe('Only 2 clash-free timetables exist for these courses.');
  });

  it('skips full groups but keeps a full group the draft already holds a seat in', () => {
    const full = slot('Lecture', 1, 'Sunday', '08:15', '09:45', { maxCapacity: 5, assignedCount: 5 });
    const open = slot('Lecture', 2, 'Monday', '08:15', '09:45');
    const base = { code: 'A 1', courseOver: { tutorialHours: 0 }, slots: [full, open] };
    const withoutSeat = suggestTimetables({ ...setup([base]) });
    expect(withoutSeat.options).toHaveLength(1);
    expect(withoutSeat.options[0].assignments[0].slotIds).toEqual([open._id]);
    const withSeat = suggestTimetables({ ...setup([{ ...base, assignedSlots: [full._id] }]) });
    expect(withSeat.options).toHaveLength(2);
  });

  it('names the course when a required session type has no slot, every group is full, or the offering is unpublished', () => {
    const noTutorial = suggestTimetables({ ...setup([{ code: 'A 1', slots: [slot('Lecture', 1, 'Sunday', '08:15', '09:45')] }]) });
    expect(noTutorial.options).toEqual([]);
    expect(noTutorial.problems).toEqual([{ courseCode: 'A 1', message: 'A 1 has no tutorial slot this term.' }]);

    const allFull = suggestTimetables({ ...setup([{ code: 'A 1', courseOver: { tutorialHours: 0 },
      slots: [slot('Lecture', 1, 'Sunday', '08:15', '09:45', { maxCapacity: 1, assignedCount: 1 })] }]) });
    expect(allFull.problems[0].message).toBe('Every lecture group of A 1 is full.');

    const unpublished = suggestTimetables({ ...setup([{ code: 'A 1', published: false, slots: [slot('Lecture', 1, 'Sunday', '08:15', '09:45')] }]) });
    expect(unpublished.problems[0].message).toBe('A 1 has no published offering in the draft term.');
  });

  it('gives a course that meets twice a week both sessions of the chosen group', () => {
    const a = slot('Lecture', 1, 'Sunday', '08:15', '09:45');
    const b = slot('Lecture', 1, 'Tuesday', '08:15', '09:45');
    const lone = slot('Lecture', 2, 'Monday', '08:15', '09:45'); // group 2 has only one of the two sessions
    const result = suggestTimetables({ ...setup([{ code: 'A 1', courseOver: { lectureHours: 4, tutorialHours: 0 }, slots: [a, b, lone] }]) });
    expect(result.options).toHaveLength(1);
    expect(result.options[0].assignments[0].slotIds.sort()).toEqual([a._id, b._id].sort());
    expect(sessionsNeeded({ lectureHours: 4 }, 'Lecture', [a])).toBe(2);
    expect(sessionsNeeded({ lectureHours: 0 }, 'Lab', [])).toBe(0);
  });

  it('asks for courses when the draft is empty', () => {
    const result = suggestTimetables({ draftCourses: [], courseByCode: new Map(), offeringByCourse: new Map() });
    expect(result.options).toEqual([]);
    expect(result.message).toBe('Add courses to the draft before asking for a timetable.');
  });

  it('stays fast and clash-free for a full six-course week with three groups each', () => {
    const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
    const TIMES = [['08:15', '09:45'], ['10:00', '11:30'], ['11:45', '13:15'], ['13:30', '15:00'], ['15:15', '16:45']];
    const definitions = [];
    for (let n = 0; n < 6; n += 1) {
      const slots = [];
      ['Lecture', 'Tutorial', 'Lab'].forEach((type, s) => {
        for (let g = 0; g < 3; g += 1) {
          const [start, end] = TIMES[(s + g) % TIMES.length];
          slots.push(slot(type, g + 1, DAYS[(n + g * 2) % DAYS.length], start, end));
        }
      });
      definitions.push({ code: `C ${n}`, courseOver: { labHours: 2 }, slots });
    }
    const started = Date.now();
    const result = suggestTimetables({ ...setup(definitions), preferenceItems: [
      { type: 'dayOff', day: 'Thursday' }, { type: 'preferredGroup', groupNumber: '2', courseCode: 'C 0', groupType: 'lecture' },
    ] });
    expect(Date.now() - started).toBeLessThan(5000);
    expect(result.truncated).toBe(true); // 3^18 combinations: too many to try them all
    expect(result.options).toHaveLength(3);
    expect(result.options[0].metCount).toBe(2); // both preferences can be met, and the search finds it
    for (const option of result.options) {
      expect(noClash(option)).toBe(true);
      expect(option.sessions).toHaveLength(18);
    }
  });

  it('finds the true best score: checked against trying every combination on 60 random timetables', () => {
    let seed = 20261212;
    const random = (limit) => { seed = (seed * 1664525 + 1013904223) % 4294967296; return Math.floor((seed / 4294967296) * limit); };
    const DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday'];
    const TIMES = [['08:15', '09:45'], ['10:00', '11:30'], ['11:45', '13:15'], ['13:30', '15:00']];
    const prefs = [
      () => ({ type: 'dayOff', day: DAYS[random(4)] }), () => ({ type: 'preferredDay', day: DAYS[random(4)] }),
      () => ({ type: 'avoidedDay', day: DAYS[random(4)] }), () => ({ type: 'avoidedTime', start: '11:00', end: '15:00' }),
      () => ({ type: 'preferredTime', start: '08:00', end: '13:15' }),
      () => ({ type: 'preferredGroup', groupNumber: String(1 + random(3)), courseCode: `R ${random(3)}`, groupType: random(2) ? 'lecture' : 'tutorial' }),
    ];
    let feasible = 0;
    for (let round = 0; round < 60; round += 1) {
      const args = setup([0, 1, 2].map((c) => ({ code: `R ${c}`, slots: ['Lecture', 'Tutorial'].flatMap((type) => [1, 2, 3].map((g) => {
        const [start, end] = TIMES[random(4)];
        return slot(type, g, DAYS[random(4)], start, end);
      })) })));
      const preferenceItems = Array.from({ length: 4 }, () => prefs[random(prefs.length)]());
      // Try every combination of groups.
      const { components } = buildComponents(args.draftCourses, args.courseByCode, args.offeringByCourse);
      let best = -1; let count = 0;
      const chosen = [];
      const visit = (index) => {
        if (index === components.length) {
          count += 1;
          best = Math.max(best, evaluatePreferences(preferenceItems, chosen).filter((r) => r.met).length);
          return;
        }
        for (const choice of components[index].choices) {
          if (choice.sessions.some((a) => chosen.some((b) => overlaps(a, b)))) continue;
          chosen.push(...choice.sessions); visit(index + 1); chosen.length -= choice.sessions.length;
        }
      };
      visit(0);
      const result = suggestTimetables({ ...args, preferenceItems });
      expect(result.options).toHaveLength(Math.min(3, count));
      expect(result.truncated).toBe(false);
      if (count) {
        feasible += 1;
        expect(result.options[0].metCount).toBe(best);
        for (const option of result.options) expect(noClash(option)).toBe(true);
      }
    }
    expect(feasible).toBeGreaterThan(30);
  });

  it('evaluates every preference type', () => {
    const sessions = [
      { courseCode: 'CSEN 501', type: 'Lecture', groupNumber: 2, day: 'Monday', startTime: '08:15', endTime: '09:45' },
      { courseCode: 'CSEN 501', type: 'Tutorial', groupNumber: 1, day: 'Tuesday', startTime: '13:30', endTime: '15:00' },
    ];
    const met = (item) => evaluatePreferences([item], sessions)[0].met;
    expect(met({ type: 'preferredDay', day: 'Monday' })).toBe(true);
    expect(met({ type: 'preferredDay', day: 'Sunday' })).toBe(false);
    expect(met({ type: 'avoidedDay', day: 'Tuesday' })).toBe(false);
    expect(met({ type: 'dayOff', day: 'Thursday' })).toBe(true);
    expect(met({ type: 'preferredTime', start: '08:00', end: '15:00' })).toBe(true);
    expect(met({ type: 'preferredTime', start: '08:00', end: '12:00' })).toBe(false);
    expect(met({ type: 'preferredTime', start: '08:00', end: '12:00', day: 'Monday' })).toBe(true);
    expect(met({ type: 'avoidedTime', start: '13:00', end: '16:00' })).toBe(false);
    expect(met({ type: 'avoidedTime', start: '13:00', end: '16:00', day: 'Monday' })).toBe(true);
    // touching the edge of an avoided range is not an overlap
    expect(met({ type: 'avoidedTime', start: '09:45', end: '13:30' })).toBe(true);
    expect(met({ type: 'preferredGroup', groupNumber: '2', courseCode: 'csen 501', groupType: 'lecture' })).toBe(true);
    expect(met({ type: 'preferredGroup', groupNumber: '2', courseCode: 'CSEN 501' })).toBe(false);
    expect(met({ type: 'preferredGroup', groupNumber: '1', courseCode: 'CSEN 999' })).toBe(false);
    expect(met({ type: 'somethingElse' })).toBe(false);
  });
});

describe('Term demand planner', () => {
  const winter = { _id: 'w', name: 'Winter', academicYear: '2026/2027' };
  const spring = { _id: 's', name: 'Spring', academicYear: '2026/2027' };
  const summer = { _id: 'u', name: 'Summer', academicYear: '2026/2027' };
  const course = (code, over = {}) => ({ _id: `c-${code}`, code, name: code, type: 'core', faculty: 'MET', majors: ['CS'],
    lectureHours: 2, tutorialHours: 2, labHours: 0, recommendedSemester: 5, offeringSeason: ['Winter'], prerequisites: [], ...over });
  const student = (n, over = {}) => ({ _id: `s${n}`, faculty: 'MET', major: 'CS', currentSemester: 5, ...over });
  const reg = (studentId, code, over = {}) => ({ student: studentId, offering: { course: { code } }, term: { _id: 'old', termStart: '2025-09-01' }, status: 'registered', ...over });
  const offering = (c, slots, over = {}) => ({ _id: `o-${c.code}`, course: c._id, published: true, slots, ...over });

  it('counts placed, repeating and on-plan students against the scarcest session type', () => {
    const c = course('CSEN 501');
    const students = [1, 2, 3, 4, 5, 6].map((n) => student(n));
    const result = buildTermDemand({
      term: winter, referenceTerm: winter, courses: [c], students,
      offerings: [offering(c, [slot('Lecture', 1, 'Sunday', '08:15', '09:45', { maxCapacity: 60 }),
        slot('Tutorial', 1, 'Monday', '08:15', '09:45', { maxCapacity: 2 }), slot('Tutorial', 2, 'Tuesday', '08:15', '09:45', { maxCapacity: 2 })])],
      registrations: [
        reg('s1', 'CSEN 501', { term: { _id: 'w' } }), // already registered this term
        reg('s2', 'CSEN 501', { academicResult: 'failed' }), // repeating
        reg('s3', 'CSEN 501', { academicResult: 'passed' }), // done
        reg('s4', 'CSEN 501', { term: { _id: 'w' }, status: 'dropped' }), // dropped: back on plan
      ],
      drafts: [{ student: 's5', term: 'w', courses: [{ courseCode: 'CSEN 501' }] }],
    });
    const row = result.rows[0];
    expect(row.demand).toEqual({ placed: 2, repeating: 1, onPlan: 2 }); // s1+s5 placed, s2 repeating, s4+s6 on plan
    expect(row.need).toBe(5);
    expect(row.seats).toBe(4);
    expect(row.bottleneck).toBe('Tutorial');
    expect(row.shortfall).toBe(1);
    expect(row.status).toBe('shortfall');
    expect(row.nextGroupNumber).toBe(3);
    expect(result.summary).toMatchObject({ courses: 1, shortfalls: 1, studentsWithoutSeat: 1, students: 6 });
  });

  it('clears the shortfall once a group is added', () => {
    const c = course('CSEN 501', { tutorialHours: 0 });
    const students = [1, 2, 3].map((n) => student(n));
    const slots = [slot('Lecture', 1, 'Sunday', '08:15', '09:45', { maxCapacity: 2 })];
    const before = buildTermDemand({ term: winter, referenceTerm: winter, courses: [c], students, offerings: [offering(c, slots)] });
    expect(before.rows[0]).toMatchObject({ need: 3, seats: 2, shortfall: 1, status: 'shortfall' });
    const after = buildTermDemand({ term: winter, referenceTerm: winter, courses: [c], students,
      offerings: [offering(c, [...slots, slot('Lecture', 2, 'Monday', '08:15', '09:45', { maxCapacity: 2 })])] });
    expect(after.rows[0]).toMatchObject({ need: 3, seats: 4, shortfall: 0, status: 'ok', bottleneck: null, spare: 1 });
    expect(after.summary.shortfalls).toBe(0);
  });

  it('leaves out students of another major, unmet prerequisites, later semesters and electives', () => {
    const c = course('CSEN 501', { prerequisites: ['CSEN 301'] });
    const elective = course('CSEN 901', { type: 'elective' });
    const result = buildTermDemand({
      term: winter, referenceTerm: winter, courses: [c, elective],
      offerings: [offering(c, [slot('Lecture', 1, 'Sunday', '08:15', '09:45')]), offering(elective, [slot('Lecture', 1, 'Monday', '08:15', '09:45')])],
      students: [student(1), student(2, { major: 'DMET' }), student(3, { currentSemester: 3 }), student(4)],
      registrations: [reg('s1', 'CSEN 301', { academicResult: 'passed' }), reg('s3', 'CSEN 301', { academicResult: 'passed' })],
    });
    const byCode = Object.fromEntries(result.rows.map((row) => [row.code, row]));
    expect(byCode['CSEN 501'].demand).toEqual({ placed: 0, repeating: 0, onPlan: 1 }); // only s1
    expect(byCode['CSEN 901'].need).toBe(0);
  });

  it('lists a needed course with no offering, and hides unneeded courses without one', () => {
    const needed = course('CSEN 501');
    const unneeded = course('CSEN 701', { recommendedSemester: 7 });
    const result = buildTermDemand({ term: winter, referenceTerm: winter, courses: [needed, unneeded], students: [student(1)], offerings: [] });
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0]).toMatchObject({ code: 'CSEN 501', status: 'no-offering', seats: 0, shortfall: 1, offeringId: null });
  });

  it('plans the next term one semester ahead and treats current courses as passed', () => {
    const c = course('CSEN 601', { recommendedSemester: 6, offeringSeason: ['Spring'], prerequisites: ['CSEN 501'] });
    const args = { courses: [c], offerings: [offering(c, [slot('Lecture', 1, 'Sunday', '08:15', '09:45')])],
      students: [student(1)], registrations: [reg('s1', 'CSEN 501', { term: { _id: 'w' } })] };
    expect(buildTermDemand({ ...args, term: spring, referenceTerm: winter }).rows[0].demand.onPlan).toBe(1);
    expect(semesterOffset(winter, spring)).toBe(1);
    expect(semesterOffset(winter, { _id: 'x', name: 'Winter', academicYear: '2027/2028' })).toBe(2);
    expect(semesterOffset(winter, winter)).toBe(0);
    expect(semesterOffset(winter, summer)).toBeNull();
    expect(semesterOffset(spring, winter)).toBe(-1);
  });

  it('counts only repeats in a Summer term', () => {
    const c = course('CSEN 501', { offeringSeason: ['Winter', 'Summer'] });
    const result = buildTermDemand({ term: summer, referenceTerm: winter, courses: [c], students: [student(1), student(2)],
      offerings: [offering(c, [slot('Lecture', 1, 'Sunday', '08:15', '09:45')])],
      registrations: [reg('s1', 'CSEN 501', { academicResult: 'unattended' })] });
    expect(result.rows[0].demand).toEqual({ placed: 0, repeating: 1, onPlan: 0 });
    expect(result.cohortDemand).toBe(false);
  });

  it('halves the seats of a session type that meets twice a week', () => {
    const c = course('CSEN 501', { lectureHours: 4, tutorialHours: 0 });
    const seats = seatSummary(c, { slots: [slot('Lecture', 1, 'Sunday', '08:15', '09:45', { maxCapacity: 40 }), slot('Lecture', 1, 'Tuesday', '08:15', '09:45', { maxCapacity: 40 })] });
    expect(seats.seats).toBe(40);
    expect(seatSummary(c, { slots: [] })).toEqual({ seats: 0, bottleneck: null, byType: [] });
  });

  it('flags half-empty groups that fit together, only while everyone still has a seat', () => {
    const c = course('CSEN 501', { tutorialHours: 0 });
    const slots = [slot('Lecture', 1, 'Sunday', '08:15', '09:45', { maxCapacity: 30, assignedCount: 8 }),
      slot('Lecture', 2, 'Monday', '08:15', '09:45', { maxCapacity: 30, assignedCount: 10 }),
      slot('Lecture', 3, 'Tuesday', '08:15', '09:45', { maxCapacity: 30, assignedCount: 28 })];
    const merges = mergeSuggestions(c, { slots }, 46);
    expect(merges).toHaveLength(1);
    expect(merges[0]).toMatchObject({ type: 'Lecture', fromGroup: 1, intoGroup: 2, combined: 18, capacity: 30 });
    expect(mergeSuggestions(c, { slots }, 70)).toEqual([]); // 60 seats would not cover 70 students
    expect(mergeSuggestions(c, { slots: slots.slice(2) }, 0)).toEqual([]); // a single group
    const tooBig = [slot('Lecture', 1, 'Sunday', '08:15', '09:45', { maxCapacity: 20, assignedCount: 10 }),
      slot('Lecture', 2, 'Monday', '08:15', '09:45', { maxCapacity: 30, assignedCount: 25 })];
    expect(mergeSuggestions(c, { slots: tooBig }, 0)).toEqual([]); // group 2 is not half empty
    const unused = [slot('Lecture', 1, 'Sunday', '08:15', '09:45', { maxCapacity: 30, assignedCount: 0 }),
      slot('Lecture', 2, 'Monday', '08:15', '09:45', { maxCapacity: 30, assignedCount: 5 })];
    expect(mergeSuggestions(c, { slots: unused }, 0)).toEqual([]); // an empty group is unused, not half empty
  });

  it('sorts the largest shortfall first', () => {
    const a = course('AAA 1', { tutorialHours: 0 });
    const b = course('BBB 1', { tutorialHours: 0 });
    const result = buildTermDemand({ term: winter, referenceTerm: winter, courses: [a, b], students: [1, 2, 3].map((n) => student(n)),
      offerings: [offering(a, [slot('Lecture', 1, 'Sunday', '08:15', '09:45', { maxCapacity: 2 })]),
        offering(b, [slot('Lecture', 1, 'Monday', '08:15', '09:45', { maxCapacity: 1 })])] });
    expect(result.rows.map((row) => [row.code, row.shortfall])).toEqual([['BBB 1', 2], ['AAA 1', 1]]);
  });
});

describe('Probation planner: GPA projection', () => {
  const old = { termStart: '2025-09-01' };
  const now = { name: 'Winter', academicYear: '2026/2027', termStart: '2026-09-01' };
  const graded = (id, code, grade, creditHours, term = old) => ({ _id: id, status: 'registered', grade,
    academicResult: grade === 'F' ? 'failed' : 'passed', offering: { course: { _id: `c-${code}`, code, name: code, creditHours } }, term });
  const taking = (id, code, creditHours) => ({ _id: id, status: 'registered',
    offering: { course: { _id: `c-${code}`, code, name: code, creditHours } }, term: now });

  it('matches the recorded GPA when no grade is entered', () => {
    const result = projectGpa([graded('r1', 'A', 'B', 4), graded('r2', 'B', 'D', 4), taking('r3', 'C', 4)]);
    expect(result.current).toEqual({ gpa: 3, creditHours: 8, standing: 'Good Academic Standing' });
    expect(result.projected.gpa).toBe(3);
    expect(result.crossesLine).toBe(false);
    expect(result.courses).toEqual([{ registrationId: 'r3', code: 'C', name: 'C', creditHours: 4, term: 'Winter 2026/2027', expectedGrade: null }]);
  });

  it('flips to probation when the expected grades push the GPA to 3.7, and back', () => {
    const registrations = [graded('r1', 'A', 'C', 6), graded('r2', 'B', 'C-', 6), taking('r3', 'C', 6), taking('r4', 'D', 6)];
    const bad = projectGpa(registrations, [{ registrationId: 'r3', grade: 'F' }, { registrationId: 'r4', grade: 'D' }]);
    expect(bad.current.standing).toBe('Good Academic Standing');
    expect(bad.projected.gpa).toBe(3.8); // (3.0 + 3.3 + 5.0 + 4.0) / 4
    expect(bad.projected.standing).toBe('Probation');
    expect(bad.crossesLine).toBe(true);
    expect(bad.projected.margin).toBe(-0.1);
    const good = projectGpa(registrations, [{ registrationId: 'r3', grade: 'b' }, { registrationId: 'r4', grade: 'D' }]);
    expect(good.projected.gpa).toBe(3.1);
    expect(good.projected.standing).toBe('Good Academic Standing');
    expect(good.expectedGrades).toEqual([{ registrationId: 'r3', grade: 'B' }, { registrationId: 'r4', grade: 'D' }]);
  });

  it('treats exactly 3.7 as probation', () => {
    const result = projectGpa([graded('r1', 'A', 'D+', 4), taking('r2', 'B', 4)], [{ registrationId: 'r2', grade: 'D+' }]);
    expect(result.projected.gpa).toBe(3.7);
    expect(result.projected.standing).toBe('Probation');
    expect(result.projected.margin).toBe(0);
  });

  it('replaces an earlier F when the course is being retaken and passed', () => {
    const registrations = [graded('r1', 'MATH', 'F', 6), graded('r2', 'B', 'D', 6), taking('r3', 'MATH', 6)];
    expect(projectGpa(registrations).current.gpa).toBe(4.5);
    const result = projectGpa(registrations, [{ registrationId: 'r3', grade: 'C' }]);
    expect(result.projected.gpa).toBe(3.5); // the F no longer counts: (4.0 + 3.0) / 2
    expect(result.projected.creditHours).toBe(12);
    expect(result.crossesLine).toBe(true);
  });

  it('works out the grade needed to recover', () => {
    // On probation at 4.0 over 12 hours, taking 12 more: needs an average below 3.3 to end under 3.65.
    const registrations = [graded('r1', 'A', 'D', 6), graded('r2', 'B', 'D', 6), taking('r3', 'C', 6), taking('r4', 'D', 6)];
    const result = projectGpa(registrations);
    expect(result.current.standing).toBe('Probation');
    expect(result.target).toMatchObject({ achievable: true, alwaysSafe: false, grade: 'C', points: 3, courses: 2, creditHours: 12, gpa: 3.5 });
    // With one grade entered the target covers only the course that is left.
    const partial = projectGpa(registrations, [{ registrationId: 'r3', grade: 'A+' }]);
    expect(partial.target).toMatchObject({ achievable: true, grade: 'D', courses: 1, creditHours: 6 });
    // Everything entered: nothing left to aim for.
    expect(projectGpa(registrations, [{ registrationId: 'r3', grade: 'C' }, { registrationId: 'r4', grade: 'C' }]).target).toBeNull();
  });

  it('says when recovery is out of reach this term, with the best possible GPA', () => {
    const registrations = [graded('r1', 'A', 'F', 30), taking('r2', 'B', 2)];
    const result = projectGpa(registrations);
    expect(result.target).toMatchObject({ achievable: false, grade: null, bestGpa: 4.7 });
  });

  it('says any passing grade is enough when even an F stays under the line', () => {
    const registrations = [graded('r1', 'A', 'A', 60), taking('r2', 'B', 2)];
    const result = projectGpa(registrations);
    expect(result.target).toMatchObject({ achievable: true, alwaysSafe: true, grade: 'D' });
  });

  it('ignores grades for courses that are not being taken, invalid grades and dropped courses', () => {
    const registrations = [graded('r1', 'A', 'B', 4), taking('r2', 'B', 4), { ...taking('r3', 'C', 4), status: 'dropped' }];
    const result = projectGpa(registrations, [
      { registrationId: 'r1', grade: 'F' }, { registrationId: 'r2', grade: 'Z' }, { registrationId: 'r3', grade: 'F' }, { registrationId: 'nope', grade: 'F' }, null,
    ]);
    expect(result.projected.gpa).toBe(2);
    expect(result.expectedGrades).toEqual([]);
    expect(result.courses.map((course) => course.registrationId)).toEqual(['r2']);
  });

  it('handles a student with no grades and no courses', () => {
    const result = projectGpa([]);
    expect(result.current).toEqual({ gpa: null, creditHours: 0, standing: null });
    expect(result.projected.margin).toBeNull();
    expect(result.target).toBeNull();
    expect(result.courses).toEqual([]);
  });

  it('finds who is close to the line', () => {
    expect(nearLine(3.5)).toEqual({ distance: 0.2, side: 'At risk' });
    expect(nearLine(3.7)).toEqual({ distance: 0, side: 'On probation' });
    expect(nearLine(4.2)).toEqual({ distance: 0.5, side: 'On probation' });
    expect(nearLine(3.2)).toEqual({ distance: 0.5, side: 'At risk' });
    expect(nearLine(3.1)).toBeNull();
    expect(nearLine(4.3)).toBeNull();
    expect(nearLine(null)).toBeNull();
  });
});

describe('Graduation roadmap', () => {
  const course = (code, semester, prerequisites = [], over = {}) => ({ code, name: code, type: 'core', creditHours: 6,
    recommendedSemester: semester, offeringSeason: [semester % 2 ? 'Winter' : 'Spring'], prerequisites, ...over });
  const terms = futureTerms([], new Date('2026-12-12T00:00:00Z'), 30); // Spring 2026/2027, Summer, Winter 2027/2028 ...
  const catalog = [course('A1', 1), course('B2', 2, ['A1']), course('C3', 3, ['B2']), course('D4', 4, ['C3']), course('E3', 3),
    course('X9', 9, [], { type: 'elective' })];
  const history = (over = {}) => ({ completedCourses: [], currentCourses: [], failedCourses: [], remainingCourses: [], ...over });
  const student = { major: 'CS' };
  const asRemaining = (codes) => catalog.filter((c) => codes.includes(c.code));

  it('starts planning from the term after the current one', () => {
    expect(terms.slice(0, 4).map((t) => `${t.name} ${t.academicYear}`)).toEqual(
      ['Spring 2026/2027', 'Summer 2026/2027', 'Winter 2027/2028', 'Spring 2027/2028']);
    expect(termsBetween(terms, -1, 3)).toBe(3); // Spring, Winter, Spring: the Summer is skipped
    expect(termsBetween(terms, 0, 1)).toBe(1); // landing in a Summer counts it
  });

  it('colours courses, finds the earliest graduation term and the delay of failing each course', () => {
    const roadmap = buildRoadmap({ student, catalogCourses: catalog, terms, baseCreditHourLimit: 30, history: history({
      completedCourses: [{ code: 'A1' }], currentCourses: [{ code: 'E3' }], failedCourses: [{ code: 'B2' }],
      remainingCourses: asRemaining(['B2', 'C3', 'D4']),
    }) });
    const byCode = Object.fromEntries(roadmap.courses.map((c) => [c.code, c]));
    expect(roadmap.courses.map((c) => c.code)).toEqual(['A1', 'B2', 'C3', 'E3', 'D4']); // electives are left out
    expect(Object.fromEntries(roadmap.courses.map((c) => [c.code, c.status]))).toEqual(
      { A1: 'passed', B2: 'failed', C3: 'remaining', E3: 'current', D4: 'remaining' });
    // B2 Spring 26/27 -> C3 Winter 27/28 -> D4 Spring 27/28
    expect(byCode.B2.plannedTerm).toBe('Spring 2026/2027');
    expect(byCode.C3.plannedTerm).toBe('Winter 2027/2028');
    expect(roadmap.graduation).toMatchObject({ known: true, term: 'Spring 2027/2028', termsRemaining: 3 });
    // Failing B2 pushes the whole chain back one academic year: two terms.
    expect(byCode.B2.impact).toMatchObject({ delayTerms: 2, newGraduation: 'Spring 2028/2029',
      message: 'Failing this delays graduation by 2 terms, to Spring 2028/2029.' });
    expect(byCode.C3.impact.delayTerms).toBe(2);
    expect(byCode.D4.impact.delayTerms).toBe(2);
    expect(byCode.A1.impact).toMatchObject({ delayTerms: 0, message: 'Already passed. It no longer affects your graduation term.' });
    // E3 (taken now, Winter only) can be retaken in Winter 27/28 without moving the last term.
    expect(byCode.E3.impact.delayTerms).toBe(0);
    expect(byCode.B2.dependents).toEqual(['C3']);
    expect(byCode.B2.unlocksCount).toBe(2);
    expect(byCode.C3.prerequisites).toEqual(['B2']);
    expect(roadmap.summary).toMatchObject({ total: 5, passed: 1, current: 1, failed: 1, remaining: 2, outstanding: 3, criticalCourses: 3, worstDelay: 2 });
    expect(roadmap.semesters).toEqual([1, 2, 3, 4]);
  });

  it('counts the delay of failing a course being taken now that later courses depend on', () => {
    const roadmap = buildRoadmap({ student, catalogCourses: catalog, terms, baseCreditHourLimit: 30, history: history({
      completedCourses: [{ code: 'A1' }, { code: 'B2' }, { code: 'E3' }], currentCourses: [{ code: 'C3' }], remainingCourses: asRemaining(['D4']),
    }) });
    const byCode = Object.fromEntries(roadmap.courses.map((c) => [c.code, c]));
    expect(roadmap.graduation.term).toBe('Spring 2026/2027');
    // C3 again in Winter 27/28, then D4 in Spring 27/28.
    expect(byCode.C3.impact).toMatchObject({ delayTerms: 2, newGraduation: 'Spring 2027/2028' });
  });

  it('reports a finished student and one who only has current courses left', () => {
    const done = buildRoadmap({ student, catalogCourses: catalog, terms, baseCreditHourLimit: 30,
      history: history({ completedCourses: catalog.map((c) => ({ code: c.code })) }) });
    expect(done.graduation).toMatchObject({ known: true, term: null, termsRemaining: 0, message: 'All required courses are completed.' });
    expect(done.summary.criticalCourses).toBe(0);
    const last = buildRoadmap({ student, catalogCourses: catalog, terms, baseCreditHourLimit: 30,
      history: history({ completedCourses: ['A1', 'B2', 'C3', 'E3'].map((code) => ({ code })), currentCourses: [{ code: 'D4' }] }) });
    expect(last.graduation.message).toBe('You graduate once the courses you are taking now are passed.');
    expect(last.courses.find((c) => c.code === 'D4').impact).toMatchObject({ delayTerms: 1, newGraduation: 'Spring 2026/2027' });
  });

  it('marks a required course that is no longer outstanding as waived', () => {
    const roadmap = buildRoadmap({ student, catalogCourses: catalog, terms, baseCreditHourLimit: 30,
      history: history({ completedCourses: [{ code: 'A1' }], remainingCourses: asRemaining(['C3', 'D4', 'E3']) }) });
    const b2 = roadmap.courses.find((c) => c.code === 'B2');
    expect(b2.status).toBe('waived');
    expect(b2.impact.delayTerms).toBe(0);
    expect(roadmap.graduation.known).toBe(true); // C3 is not blocked by the waived B2
  });

  it('explains a plan that cannot be built instead of failing', () => {
    const roadmap = buildRoadmap({ student, catalogCourses: [course('BIG', 1, [], { creditHours: 40 })], terms, baseCreditHourLimit: 30,
      history: history({ remainingCourses: [course('BIG', 1, [], { creditHours: 40 })] }) });
    expect(roadmap.graduation.known).toBe(false);
    expect(roadmap.graduation.message).toMatch(/exceeds/);
    expect(roadmap.courses[0].impact.delayTerms).toBeNull();
  });

  it('treats prerequisites outside the required courses as met and says so', () => {
    const roadmap = buildRoadmap({ student, catalogCourses: [course('Z1', 2, ['OUT 1'])], terms, baseCreditHourLimit: 30,
      history: history({ remainingCourses: [course('Z1', 2, ['OUT 1'])] }) });
    expect(roadmap.graduation.term).toBe('Spring 2026/2027');
    expect(roadmap.courses[0].prerequisites).toEqual([]);
    expect(roadmap.assumptions.join(' ')).toMatch(/OUT 1/);
  });

  it('keeps the graduation plan generator unchanged when no retake term is given', () => {
    const args = { remainingCourses: asRemaining(['B2', 'C3']), catalogCourses: catalog, completedCodes: ['A1'], terms, baseCreditHourLimit: 30 };
    const plain = buildGraduationPlan(args);
    expect(plain.terms.map((t) => [t.name, t.courses.map((c) => c.code)])).toEqual([['Spring', ['B2']], ['Winter', ['C3']]]);
    const delayed = buildGraduationPlan({ ...args, notBeforeTerm: { B2: 1 } });
    expect(delayed.terms.map((t) => `${t.name} ${t.academicYear}`)).toEqual(['Spring 2027/2028', 'Winter 2028/2029']);
  });
});

describe('Request turnaround tracker', () => {
  const NOW = new Date('2026-12-12T12:00:00Z');
  const hoursAgo = (hours) => new Date(NOW.getTime() - hours * 3600000);
  const omar = { _id: 'st1', fullName: 'Omar Hassan', studentId: '64-20001' };

  it('measures decided and pending requests of every type', () => {
    const steps = collectSteps({
      extraHours: [
        { _id: 'e1', student: omar, code: 'EHR-1', requestedHours: 3, createdAt: hoursAgo(100), updatedAt: hoursAgo(10),
          decision: { status: 'Approved', at: hoursAgo(76) }, settlement: { status: 'Paid' } },
        { _id: 'e2', student: omar, code: 'EHR-2', requestedHours: 2, createdAt: hoursAgo(60), decision: { status: 'Pending' } },
        { _id: 'e3', student: omar, code: 'EHR-3', requestedHours: 2, createdAt: hoursAgo(200), updatedAt: hoursAgo(150),
          decision: { status: 'Approved', at: hoursAgo(180) }, settlement: { status: 'Awaiting Payment Choice' } },
      ],
      removals: [{ _id: 'm1', student: omar, courseCode: 'CSEN 301', reasonType: 'Restricted course pair', status: 'Rejected', submittedAt: hoursAgo(50), reviewedAt: hoursAgo(40) }],
      slotChanges: [{ _id: 'sc1', student: omar, courseCode: 'CSEN 501', slotType: 'Tutorial', status: 'Withdrawn', submittedAt: hoursAgo(30), withdrawnAt: hoursAgo(29) },
        { _id: 'sc2', student: omar, courseCode: 'CSEN 503', slotType: 'Lab', status: 'Pending', submittedAt: hoursAgo(10) }],
      exitExams: [{ _id: 'x1', student: omar, courseCode: 'MATH 301', status: 'Pending', createdAt: hoursAgo(49) }],
      graduationPlans: [{ _id: 'g1', student: omar, status: 'Submitted', submittedAt: hoursAgo(80) },
        { _id: 'g2', student: omar, status: 'Accepted', submittedAt: hoursAgo(90), coordinatorDecision: { reviewedAt: hoursAgo(60) } },
        { _id: 'g3', student: omar, status: 'Draft', submittedAt: hoursAgo(20), coordinatorDecision: { reviewedAt: hoursAgo(300) } }, // old round: skipped
        { _id: 'g4', student: omar, status: 'Draft', submittedAt: null }],
      reversals: [{ _id: 'f1', student: omar, requestCode: 'EHR-1', kind: 'Refund', status: 'Approved', createdAt: hoursAgo(24), updatedAt: hoursAgo(12) }],
    });
    const report = summarizeTurnaround(steps, { now: NOW });
    const row = (key) => report.rows.find((item) => item.key === key);
    expect(row('extra_hours_decision')).toMatchObject({ completed: 2, averageHours: 22, medianHours: 22, longestHours: 24, withinTarget: 100, pending: 1, oldestPendingHours: 60, overdue: 1 });
    expect(row('extra_hours_settlement')).toMatchObject({ completed: 1, averageHours: 66, pending: 1, oldestPendingHours: 180, overdue: 1 });
    expect(row('removal_decision')).toMatchObject({ completed: 1, averageHours: 10, pending: 0, overdue: 0 });
    expect(row('slot_change_decision')).toMatchObject({ completed: 1, averageHours: 1, pending: 1, overdue: 0 });
    expect(row('exit_exam_decision')).toMatchObject({ completed: 0, averageHours: null, withinTarget: null, pending: 1, overdue: 1 });
    expect(row('graduation_plan_review')).toMatchObject({ completed: 1, averageHours: 30, pending: 1, overdue: 1 });
    expect(row('financial_reversal_decision')).toMatchObject({ completed: 1, averageHours: 12 });
    expect(report.rows).toHaveLength(9);
    // Most overdue first.
    expect(report.overdue.map((item) => item.escalationKey)).toEqual(
      ['extra_hours_settlement:e3', 'extra_hours_decision:e2', 'graduation_plan_review:g1', 'exit_exam_decision:x1']);
    expect(report.overdue[0]).toMatchObject({ waitingHours: 180, targetHours: 72, overdueHours: 108, escalated: false, owner: 'Student',
      student: { fullName: 'Omar Hassan', studentId: '64-20001' } });
    expect(report.summary).toMatchObject({ completed: 7, pending: 5, overdue: 4, escalated: 0, withinTarget: 100 });
  });

  it('is not overdue at exactly the target and is overdue just after it', () => {
    const at = (hours) => summarizeTurnaround(collectSteps({ exitExams: [{ _id: 'x', student: omar, courseCode: 'M', status: 'Pending', createdAt: hoursAgo(hours) }] }), { now: NOW });
    expect(at(48).overdue).toHaveLength(0);
    expect(at(48.5).overdue).toHaveLength(1);
  });

  it('marks requests that were already escalated', () => {
    const steps = collectSteps({ exitExams: [{ _id: 'x1', student: omar, courseCode: 'M', status: 'Pending', createdAt: hoursAgo(100) }] });
    const when = hoursAgo(5);
    const report = summarizeTurnaround(steps, { now: NOW, escalated: new Map([['exit_exam_decision:x1', when]]) });
    expect(report.overdue[0]).toMatchObject({ escalated: true, escalatedAt: when });
    expect(report.summary.escalated).toBe(1);
  });

  it('follows an advising schedule from review to processing using the recorded workflow actions', () => {
    const action = (id, student, kind, state, hours) => ({ _id: id, student, kind, state, createdAt: hoursAgo(hours) });
    const sara = { _id: 'st2', fullName: 'Sara Ali', studentId: '64-20002' };
    const steps = collectSteps({
      actions: [
        action('a1', omar, 'review', 'Ready for Student Review', 120), action('a2', omar, 'review', 'Approved', 100), action('a3', omar, 'processing', 'processed', 90),
        action('b1', sara, 'review', 'Ready for Student Review', 80),
      ],
      drafts: [{ student: 'st1', status: 'Processed' }, { student: 'st2', status: 'Ready for Student Review' }],
    });
    const report = summarizeTurnaround(steps, { now: NOW });
    const row = (key) => report.rows.find((item) => item.key === key);
    expect(row('schedule_review')).toMatchObject({ completed: 1, averageHours: 20, pending: 1, overdue: 1 });
    expect(row('schedule_processing')).toMatchObject({ completed: 1, averageHours: 10, pending: 0 });
    expect(report.overdue[0]).toMatchObject({ key: 'schedule_review', reference: 'b1', student: { fullName: 'Sara Ali' } });
  });

  it('does not count a review that was reopened, or records with broken dates', () => {
    const steps = collectSteps({
      actions: [{ _id: 'a1', student: omar, kind: 'review', state: 'Ready for Student Review', createdAt: hoursAgo(120) },
        { _id: 'a2', student: omar, kind: 'review', state: 'Approved', createdAt: hoursAgo(100) },
        { _id: 'a3', student: omar, kind: 'draft', state: 'Draft', createdAt: hoursAgo(90) }],
      drafts: [{ student: 'st1', status: 'Draft' }],
      exitExams: [{ _id: 'x1', student: omar, courseCode: 'M', status: 'Pending' }, // no start time
        { _id: 'x2', student: omar, courseCode: 'M', status: 'Approved', createdAt: hoursAgo(5), reviewedAt: hoursAgo(9) }], // ends before it starts
    });
    expect(steps.map((step) => step.key)).toEqual(['schedule_review']);
    expect(summarizeTurnaround([], { now: NOW }).summary).toEqual({ completed: 0, pending: 0, overdue: 0, escalated: 0, withinTarget: null });
  });

  it('writes durations in days and hours', () => {
    expect(durationText(0)).toBe('0 hours');
    expect(durationText(1)).toBe('1 hour');
    expect(durationText(48)).toBe('2 days');
    expect(durationText(51.2)).toBe('2 days 3 hours');
    expect(durationText(25)).toBe('1 day 1 hour');
  });
});
