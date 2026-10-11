const User = require('../models/User');
const Term = require('../models/Term');
const SchedulingPreference = require('../models/SchedulingPreference');
const ROLES = require('../constants/roles');
const notify = require('../utils/notify');
const { DAYS, DAY_TYPES, TIME_TYPES, TYPES, GROUP_TYPES, MAX_ITEMS, MAX_NOTE } = require('../constants/preferences');

// Req 57 - an Advising Student submits or updates their scheduling preferences before the
//          advising deadline. Preferences are ranked: the order of `items` is the priority.
// Req 58 - an Advisor or Coordinator views an advising student's latest preferences.
// Preferences are only a wish list. Nothing here can override mandatory courses, prerequisites,
// capacity, timetable clashes or credit-hour rules; those are enforced when the schedule is built.

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const OBJECT_ID = /^[a-f0-9]{24}$/i;
const DAY_MS = 24 * 60 * 60 * 1000;

const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

// ---------- advising deadline (set by the Administrator in the term, req 16/17) ----------

// A deadline saved as a plain date (midnight UTC) counts until the end of that day.
const effectiveDeadline = (value) => {
  const date = new Date(value);
  const midnight = date.getUTCHours() + date.getUTCMinutes() + date.getUTCSeconds() + date.getUTCMilliseconds() === 0;
  return new Date(date.getTime() + (midnight ? DAY_MS - 1 : 0));
};

// Uses the term whose advising deadline comes next, or the most recent one if all have passed.
// With no deadline defined at all there is nothing to enforce, so submissions stay open.
async function advisingWindow(now = new Date()) {
  let term = await Term.findOne({ advisingDeadline: { $gte: new Date(now.getTime() - DAY_MS) } })
    .sort({ advisingDeadline: 1 }).lean();
  if (!term) term = await Term.findOne({ advisingDeadline: { $ne: null } }).sort({ advisingDeadline: -1 }).lean();
  if (!term || !term.advisingDeadline) return { date: null, open: true };
  return { date: term.advisingDeadline, open: now <= effectiveDeadline(term.advisingDeadline) };
}

// ---------- validation ----------

function cleanItem(raw, number) {
  const where = `Preference ${number}`;
  if (!raw || typeof raw !== 'object') return { error: `${where} is not valid` };
  const { type } = raw;
  if (!TYPES.includes(type)) return { error: `${where} has an unknown type` };

  if (DAY_TYPES.includes(type)) {
    if (!DAYS.includes(raw.day)) return { error: `${where} needs a valid day` };
    return { item: { type, day: raw.day } };
  }

  if (TIME_TYPES.includes(type)) {
    if (!TIME.test(raw.start || '') || !TIME.test(raw.end || '')) {
      return { error: `${where} needs a start and end time like 08:30` };
    }
    if (raw.start >= raw.end) return { error: `${where}: the start time must be before the end time` };
    if (raw.day && !DAYS.includes(raw.day)) return { error: `${where} has an invalid day` };
    const item = { type, start: raw.start, end: raw.end };
    if (raw.day) item.day = raw.day;
    return { item };
  }

  const groupNumber = text(raw.groupNumber, 20);
  if (!groupNumber) return { error: `${where} needs a group number` };
  if (raw.groupType && !GROUP_TYPES.includes(raw.groupType)) return { error: `${where} has an invalid group type` };
  const item = { type, groupNumber };
  const courseCode = text(raw.courseCode, 20);
  if (courseCode) item.courseCode = courseCode;
  if (raw.groupType) item.groupType = raw.groupType;
  return { item };
}

function validate(body) {
  if (!Array.isArray(body.items)) return { error: 'Send the preferences as a list called items' };
  if (body.items.length > MAX_ITEMS) return { error: `You can add at most ${MAX_ITEMS} preferences` };
  if (body.note !== undefined && typeof body.note !== 'string') return { error: 'The note must be text' };
  const note = (body.note || '').trim();
  if (note.length > MAX_NOTE) return { error: `The note can be at most ${MAX_NOTE} characters` };

  const items = [];
  const seen = new Set();
  const dayTypes = {};
  for (let i = 0; i < body.items.length; i += 1) {
    const { item, error } = cleanItem(body.items[i], i + 1);
    if (error) return { error };
    const key = JSON.stringify(item);
    if (seen.has(key)) return { error: `Preference ${i + 1} is a duplicate` };
    seen.add(key);
    if (DAY_TYPES.includes(item.type)) (dayTypes[item.day] = dayTypes[item.day] || new Set()).add(item.type);
    items.push(item);
  }

  for (const [day, types] of Object.entries(dayTypes)) {
    if (types.has('preferredDay') && (types.has('avoidedDay') || types.has('dayOff'))) {
      return { error: `${day} cannot be both a preferred day and an avoided day or day off` };
    }
  }
  return { items, note };
}

// ---------- shaping responses ----------

const toPreferences = (doc) => (doc ? {
  items: (doc.items || []).map((i) => Object.fromEntries(Object.entries(i).filter(([, v]) => v !== null && v !== undefined))),
  note: doc.note || '',
  updatedAt: doc.updatedAt,
} : null);

const findStudentDoc = (key) => {
  if (OBJECT_ID.test(key)) return User.findById(key);
  if (key.includes('@')) return User.findOne({ email: key.toLowerCase() });
  return User.findOne({ studentId: key });
};

// ---------- handlers ----------

// GET /api/preferences/me - Advising Student
exports.getMine = async (req, res) => {
  try {
    const [doc, window] = await Promise.all([
      SchedulingPreference.findOne({ student: req.user._id }).lean(),
      advisingWindow(),
    ]);
    res.json({ preferences: toPreferences(doc), deadline: window });
  } catch (err) {
    console.error('Could not load the preferences:', err.message);
    res.status(500).json({ message: 'Could not load your preferences' });
  }
};

// PUT /api/preferences/me  body: { items: [...], note }  - Advising Student
exports.saveMine = async (req, res) => {
  try {
    const window = await advisingWindow();
    if (!window.open) {
      return res.status(403).json({ message: 'The advising deadline has passed, so preferences can no longer be changed' });
    }
    const checked = validate(req.body || {});
    if (checked.error) return res.status(400).json({ message: checked.error });

    const saved = await SchedulingPreference.findOneAndUpdate(
      { student: req.user._id },
      { $set: { items: checked.items, note: checked.note } },
      { upsert: true, new: true, runValidators: true, setDefaultsOnInsert: true }
    ).lean();
    await notify([{
      user: req.user.advisor,
      message: `${req.user.fullName} (${req.user.studentId}) updated their scheduling preferences.`,
    }]);
    res.json({ message: 'Your scheduling preferences were saved', preferences: toPreferences(saved), deadline: window });
  } catch (err) {
    console.error('Could not save the preferences:', err.message);
    res.status(500).json({ message: 'Could not save your preferences' });
  }
};

// GET /api/preferences/student/:student - Advisor or Coordinator
// The student can be given as database id, student ID or GUC email. Any advisor may look.
exports.getForStudent = async (req, res) => {
  try {
    const student = await findStudentDoc(String(req.params.student).trim()).select('studentId fullName email role').lean();
    if (!student || student.role !== ROLES.ADVISING_STUDENT) {
      return res.status(404).json({ message: 'No advising student matches that ID or email' });
    }
    const doc = await SchedulingPreference.findOne({ student: student._id }).lean();
    res.json({
      student: { id: student._id, studentId: student.studentId, fullName: student.fullName, email: student.email },
      preferences: toPreferences(doc), // null when the student has not submitted any
    });
  } catch (err) {
    console.error('Could not load the student preferences:', err.message);
    res.status(500).json({ message: 'Could not load the preferences' });
  }
};

exports.ping = (req, res) => res.json({ module: 'preferences' });