# University Schedule Management System

## Motivation
Building a term schedule at the GUC Faculty of Media Engineering and Technology involves many people.
Normal students get a standard group and may want to swap it. Advising students (on probation, or
advised for another reason) need an advisor to build a personal schedule within a credit-hour
allowance. Coordinators approve extra hours, course removals, graduation plans and exit exams, and
administrators run the terms and course offerings. This project puts that whole workflow in one web
app, so every request, decision, payment and schedule change is recorded and visible to the people
who need it.

## Build Status
The client builds (`npm run build` in `client`) and the server's Jest suites pass. Known issues:
- There is no lint script; code style is kept by convention (see Code Style).
- Pages are designed and checked for laptop screens (1440 and 1920 px wide). On phones (375 px),
  some wide pages scroll sideways, and some Playwright checks at 375 px fail for that reason.
- On a 1366×768 screen, the weekly schedule is about 39 px taller than the window.
- Some Playwright suites need a running API (`schedule.live`) or their own backend
  (`schedule-history.e2e`). `registeredCourses.spec.js` still looks for an old "Courses" heading.
- Card payments use Stripe in test mode only. Without Stripe keys the gateway button is disabled.
- Google Calendar sync needs Google OAuth credentials in `server/.env`.
- Advising deadline reminders appear only in the 7 days before a term's advising deadline.
- `npm run seed` replaces every collection in the database named by `MONGO_URI`. Use your own
  database, or take a backup first.

## Code Style
- JavaScript everywhere: CommonJS (`require`) on the server, ES modules and JSX on the client.
- Two-space indentation, single quotes, semicolons, trailing commas in multi-line literals.
- `camelCase` for variables and functions, `PascalCase` for React components and Mongoose
  models, `UPPER_SNAKE_CASE` for constants (for example `ADVISING_GPA`, `REMOVAL_REASON_TYPES`).
- Server: one model per file in `server/src/models`, one router per resource in
  `server/src/routes`, its handlers in `server/src/controllers`, and shared logic in
  `server/src/services` and `server/src/utils`.
- Client: pages live under `client/src/roles/<role>/pages`. Every page is built from the shared
  components in `client/src/ui/index.jsx`, and all CSS is in `client/src/ui/theme.css`, using its
  design tokens (see `AGENTS.md`).
- Comments explain intent and cite the requirement number they implement (for example `// Req 59`).

## Screenshots
| Coordinator home | Advisor home |
|---|---|
| ![Coordinator home](docs/screenshots/coordinator-home.jpg) | ![Advisor home](docs/screenshots/advisor-home.jpg) |
| **Advising student home** | **Advisor home at 1920 px** |
| ![Advising student home](docs/screenshots/advising-student-home.jpg) | ![Advisor home at 1920 px](docs/screenshots/advisor-home-1920.png) |
| **Course catalogue** | **Extra-hours financial records** |
| ![Course catalogue](docs/screenshots/course-catalogue.png) | ![Financial records](docs/screenshots/financial-records.png) |

## Tech/Framework Used
MERN stack: MongoDB, Express, React (Vite), Node.js. Also:
- **Mongoose** (MongoDB models), **React Router 7** (routing), **Axios** (API calls)
- **JSON Web Tokens** and **bcrypt** (sign-in and passwords)
- **Nodemailer** (password-reset and probation-warning emails over SMTP)
- **Stripe** in test mode (card payments for extra hours and wallet top-ups)
- **Google Calendar API** with OAuth (calendar sync)
- **Jest** with **mongodb-memory-server** (server tests) and **Playwright** (browser tests)
- The Zodiak typeface from Fontshare

## Features
- Sign-in for five roles: administrator, coordinator, advisor, advising student and normal student,
  with password reset by email.
- Administrator: users, terms, the course catalogue (with CSV import), course offerings with
  lecture, tutorial and lab slots, and publishing.
- Copying offerings from an earlier term into a new one.
- Coordinator: assigning advisors to advising students, standard schedule groups for normal
  students, and a pending-work dashboard.
- Normal students: a weekly schedule, and whole-schedule swaps with other students.
- Advising students: a draft schedule built by the advisor, slot-change requests, scheduling
  preferences, a wallet, and paying for extra hours.
- Advisors: student details, the bachelor project, mandatory-course removals, extra-hours
  requests, graduation plans and exit exams.
- Smart planning: timetable suggestions scored against a student's preferences, a term demand
  planner, a GPA planner with a probation watchlist, a graduation roadmap with the delay of
  failing each course, and a request turnaround tracker that escalates overdue requests
  (see [Smart planning features](docs/smart-planning-features.md)).
- Academic history, transcripts, GPA and probation warnings.
- Notifications, advising deadline reminders, schedule-activity history with CSV export, and
  Google Calendar sync.

GPA uses the supplied German scale (lower is better): A+ = 0.7, A = 1.0,
A- = 1.3, B+ = 1.7, B = 2.0, B- = 2.3, C+ = 2.7, C = 3.0,
C- = 3.3, D+ = 3.7, D = 4.0, F = 5.0. A GPA below 3.7 gives the
Normal Student role and Good Academic Standing; a GPA of 3.7 or above gives
the Advising Student role and Probation. Students without a GPA retain their
existing role until a GPA is recorded. Staff roles are unaffected.

The classification migration preserves existing GPA numbers and course grades.
Numeric course grades shown in academic history and transcripts use the mapping
above. Both student roles can view their own history/transcript.
The advisor's All students directory reads both Normal Student and Advising Student
accounts from the MongoDB database configured for the server; it does not generate
or import student records.
Update a student's GPA using `User.save()`, `User.updateOne()` or
`User.findOneAndUpdate()` to apply role and standing consistently; raw collection
writes and bulk writes bypass these model rules. Role changes invalidate old
login sessions so users sign in to the appropriate dashboard.

From `server`, run `npm run migrate:gpa` to preview existing student classification
changes, then `npm run migrate:gpa -- --apply` to apply them atomically to
the database specified by `server/.env`. This does not reseed or erase records.

To reconcile stored GPAs with recorded grades, run `npm run recalculate:gpa` to
preview, then `npm run recalculate:gpa -- --apply`. GPA is the sum of numeric
grade times course credit hours, divided by the total graded credit hours.
Recorded graded attempts (including F) count; current courses and missing grades
do not. Students with no recorded grades retain their GPA. The command updates
GPA, role, and academic standing together without changing grades or schedules.
It retains precision around the 3.7 threshold rather than rounding to two decimal
places before classifying students. Re-run it after changing grades directly.
## Code Examples

**1. Credit-hour allowance** (`server/src/utils/advisingStudentSummary.js`, req 59): the standard
allowance depends on the semester, and probation cuts it to 75%.
```js
function calculateCreditHourAllowances(student) {
  const semester = Number(student.currentSemester || 0);
  let standardAllowance = null;
  if (semester >= 3 && semester <= 4) standardAllowance = 34;
  else if (semester >= 5 && semester <= 6) standardAllowance = 30;
  else if (semester === 7) standardAllowance = 28;
  else if (semester >= 8) standardAllowance = 24;
  let allowance = standardAllowance;
  const isProbation = student.gpa != null && Number.isFinite(Number(student.gpa))
    ? Number(student.gpa) >= 3.7
    : student.academicStanding === 'Probation';
  if (allowance !== null && isProbation) {
    allowance = Math.min(standardAllowance, Math.ceil(standardAllowance * 0.75));
  }
  return { standardAllowance, allowance };
}
```

**2. Role from GPA** (`server/src/constants/grading.js`): 3.7 or above means probation. Below that,
only a non-probation advising reason keeps a student in advising.
```js
function classifyGpa(gpa, advisingReason = null) {
  if (!validGpa(gpa)) throw new RangeError('GPA must be between 0.7 and 5.0');
  if (gpa >= ADVISING_GPA) return { role: ROLES.ADVISING_STUDENT, academicStanding: 'Probation' };
  return NON_PROBATION_REASONS.includes(advisingReason)
    ? { role: ROLES.ADVISING_STUDENT, academicStanding: 'Good Academic Standing' }
    : { role: ROLES.NORMAL_STUDENT, academicStanding: 'Good Academic Standing' };
}
```

**3. Next planning terms** (`server/src/services/graduationPlanService.js`, reqs 103–107): graduation
plans use the terms after the current one, taking real terms from the calendar where they exist.
```js
function futureTerms(calendarTerms, now = new Date(), count = MAX_PLANNING_TERMS) {
  const terms = [...calendarTerms].sort((a, b) => new Date(a.termStart) - new Date(b.termStart));
  const active = terms.filter((term) => new Date(term.termStart) <= now && new Date(term.termEnd) >= now);
  const upcoming = terms.filter((term) => new Date(term.termStart) > now);
  // ...picks the first planning term, then walks Winter → Spring → Summer
  for (let index = 0; index < count; index += 1) {
    result.push(byKey.get(termKey(descriptor)) || descriptor);
    descriptor = nextSeason(descriptor);
  }
  return result;
}
```

**4. Clash-free timetable** (`server/src/seedScenarios.js`): a backtracking search for one group per
course, so that no two sessions overlap.
```js
const chosen = [];
const solve = (i) => {
  if (i === courses.length) return true;
  for (const option of options[i]) {
    if (option.some((s) => chosen.flat().some((c) => overlaps(c, s)))) continue;
    chosen.push(option);
    if (solve(i + 1)) return true;
    chosen.pop();
  }
  return false;
};
```

**5. Role-protected routes** (`server/src/routes/extraHoursRequests.js`): every route states which
roles may call it.
```js
router.get('/options/:studentId', protect, authorize(ROLES.ADVISOR), c.options);
router.post('/', protect, authorize(ROLES.ADVISOR), c.create);
router.post('/:id/settle/wallet', student, settle.payWithWallet);
router.post('/:id/decision', protect, authorize(ROLES.COORDINATOR), c.decide);
router.post('/:id/withdraw', protect, authorize(ROLES.ADVISOR), c.withdraw);
```

## Installation

### Backend
```bash
cd server
npm install
cp .env.example .env      # then fill in the database, JWT, and SMTP settings
npm run seed              # creates one demo user per role
npm run dev               # http://localhost:5000
```

For isolated Req 54/61 UI testing, start a local MongoDB instance and run
`npm run seed:history-fixture` from `server`. This command always writes to the
dedicated local database `acl-team-req54-61-fixtures`; it ignores `server/.env`
and never changes the normal seed data. The fixture password is `Fixture123!`.
To run the app against this fixture database, set `MONGO_URI` to
`mongodb://127.0.0.1:27017/acl-team-req54-61-fixtures` for the server process.

Password reset email is configured for Gmail SMTP (`smtp.gmail.com`, port 587 with
STARTTLS). Set `EMAIL_FROM` and `SMTP_USER` to the Gmail address that will send the
messages, and set `SMTP_PASSWORD` to that account's Google App Password. Google
requires 2-Step Verification to create an App Password; do not use your normal
Google account password. For port 465, `SMTP_SECURE` defaults to `true`; for other
ports it defaults to `false`. Keep credentials in `server/.env` and never commit
that file. Google Workspace accounts may require an administrator to enable SMTP
relay or SMTP authentication.

If `npm run seed` connects but fails with a permissions error, check the database
user's roles in MongoDB Atlas under Security → Database & Network Access. Seeding
requires the `readWrite` role on the database selected by `MONGO_URI`; a
`readAnyDatabase` role allows connecting and reading but cannot seed data. The
connection log shows the selected database. Include a database name in the URI
to choose it explicitly (for example, `/acl-team?appName=ACL`). Seeding replaces
the existing demo collections listed in `server/src/seed.js`.

### Frontend
```bash
cd client
npm install
npm run dev               # http://localhost:5173 (proxies /api to :5000)
```

## API References

All routes start with `/api` and need `Authorization: Bearer <token>` from `POST /api/auth/login`.

| Method | Route | Who | Purpose |
|---|---|---|---|
| POST | `/auth/login` | anyone | Sign in; returns a JWT |
| POST | `/students/:studentId/open-draft-schedule` | Advisor, Coordinator | Open a draft schedule (req 62) |
| PUT | `/students/:studentId/draft-schedule/slots` | Advisor, Coordinator | Assign lecture, tutorial and lab slots (reqs 76–78) |
| POST | `/students/:studentId/schedule-lifecycle` | Advisor, Coordinator | Process or reopen a schedule (reqs 81–82) |
| POST | `/schedules/slot-change-requests` | Advising student | Request a slot change (req 40) |
| PATCH | `/schedules/slot-change-requests/:id/decision` | Advisor, Coordinator | Approve or reject a slot change (req 48) |
| POST | `/extra-hours-requests` | Advisor | Request extra credit hours (req 83) |
| POST | `/extra-hours-requests/:id/decision` | Coordinator | Approve or reject extra hours (req 87) |
| POST | `/extra-hours-requests/:id/settle/wallet` | Advising student | Pay extra hours from the wallet (req 91) |
| GET | `/financial-records/export` | Coordinator, Administrator | Export financial records as CSV (req 127) |
| POST | `/mandatory-course-removal-requests` | Advisor | Request removal of a mandatory course (req 64) |
| POST | `/graduation-plans/:studentId/generate` | Advisor | Create a graduation plan (req 103) |
| POST | `/schedule-swaps` | Normal student | Open a whole-schedule swap (req 35) |
| PATCH | `/schedule-swaps/:requestId/complete` | Normal student | Complete a swap (req 37) |
| POST | `/offerings/duplicate` | Administrator | Copy offerings from an earlier term (req 24) |
| GET | `/pending-work` | Coordinator | Pending-work dashboard (req 122) |
| GET | `/students/:studentId/draft-schedule/suggestions` | Advisor, Coordinator | Up to three clash-free timetables scored against the student's preferences |
| GET | `/offerings/demand/term/:termId` | Administrator | Students who need each course against the seats offered |
| POST | `/offerings/:id/slots` | Administrator | Add a lecture, tutorial or lab group to an offering |
| GET, PUT | `/gpa-planner/me` | Students | Expected grades and the projected GPA (`POST /gpa-planner/me/preview` recalculates without saving) |
| GET | `/gpa-planner/watchlist` | Advisor, Coordinator | Students within 0.5 of the 3.7 probation line |
| GET | `/graduation-roadmap/me`, `/graduation-roadmap/student/:studentId` | Students; Advisor, Coordinator | Course map, earliest graduation term and delay if a course is failed |
| GET | `/turnaround` | Coordinator, Administrator | Waiting time per request type and step, and overdue requests |
| POST | `/turnaround/escalate` | Coordinator | Run the hourly overdue check now |

Google Calendar connection and schedule synchronization (requirement 116):
[backend setup, API contract, and implementation guide](docs/google-calendar-backend.md).

## Tests

Server tests use Jest with an in-memory MongoDB (`cd server && npm test`). Browser tests use Playwright (`cd client && npm run test:schedule`, `test:calendar`, `test:pending-work`, `test:reminders`, `test:schedule-history`). Some examples:

| Test file | What it checks |
|---|---|
| `server/tests/grading.test.js` | GPA thresholds set each seeded student's role and standing |
| `server/tests/gpaCalculation.test.js` | GPA is weighted by credit hours, and retakes replace failures |
| `server/tests/draftValidation.integration.test.js` | Draft schedules report clashes, missing slots and too many hours |
| `server/tests/extraHoursRequests.test.js` | Extra-hours eligibility, pricing and the Coordinator decision |
| `server/tests/mandatoryCourseRemovalRequests.test.js` | Removal requests are created, searched, filtered and decided |
| `server/tests/offeringDuplicate.test.js` | Copying offerings skips existing courses and reports clashes |
| `server/tests/seed.test.js` | Seed roster, history and groups, and every advisor has 4+ students |
| `client/tests/schedule.spec.js` | Weekly schedule layout, sidebar and error states in the browser |
| `server/tests/smartPlanningRules.test.js` | Rules of the five smart planning features (no database) |
| `server/tests/smartPlanningApi.test.js` | Their endpoints, roles and edge cases, with the models mocked |
| `client/tests/smart-planning.spec.js` | Their pages in the browser, with the API mocked |

### Coordinator pending-work dashboard (Req 122)

Open **Coordinator → Pending work** (`/coordinator/pending-work`), also linked from
the home shortcuts. The dashboard includes every Normal and Advising Student,
including inactive accounts, with computed workflow status, blocking step,
pending requests and next actions, current Advisor, and completed swap history.
Search by name, student ID or email; filter by student type, request type or
Advisor; group by any of those three dimensions. Summary cards switch between
all students, students needing follow-up and completed students. Request details
expand in place, and student/removal-request links open the relevant records.

The Awaiting action card opens a pending-task view: one row per counted task,
excluding completed items, with student details, blocking step, Advisor and a
follow-up link. Clicking this global card clears previous filters and groups
tasks by request type so the initial list matches its total. Filters and grouping
remain available in task view, and the selected view survives a reload.
Filters and grouping persist in the URL. The view refreshes every minute while
visible, when returning to the tab, and with Refresh dashboard. A failed refresh
shows an error and identifies the last successful snapshot as stale.

`GET /api/pending-work` is Coordinator-only and has no status-edit endpoint.
Statuses come from advising drafts, structured slot-change/removal requests,
normal schedule assignments, and `WorkflowAction` records written by validated
swap, draft/review, approval, settlement and processing commands. The dashboard
ignores `User.workflowStatus`, `blockingStep`, `pendingRequestType` and free-text
draft blocking labels. It does not fabricate earlier action history from old
demo labels or notification text. Existing drafts, assignments and structured
requests remain visible; new commands retain the missing action evidence.
The current data model has one advising draft per student; opening a new draft
starts a new action cycle so an earlier review/payment cannot complete that draft.
Request-type groups may include the same student more than once; student totals
count each student once. Completed actions remain available in request details.

### Advisor graduation plans

Advisors build graduation plans by hand; the system does not generate them.
**Graduation plans** lists every Advising Student assigned to the Advisor with
their plan status and next step. Opening a student (also reachable from their
student details page) lets the Advisor **Create plan**: a private draft with the
next Winter, Spring and Summer terms, each limited to the student's current
standard/probation credit-hour allowance plus any approved extra hours for that
term, and every outstanding required course listed as unassigned. The Advisor
chooses a term for each course. The API refuses a term in which the course is
not offered, a placement before a planned prerequisite, and a term over its
credit-hour limit. Current-term courses may satisfy later prerequisites; the
plan notes this as an assumption. Elective catalogue options are not treated as
required courses. An unfinished draft can be saved with courses still
unassigned.

Plans are saved per student and advisor. If the student's sole remaining failed
course is the only course the Advisor cannot place, the Advisor may request an
exit exam for it with a written reason. A Coordinator approves or rejects the request with a response
note in **Pending work**. Only an approved request allows that one failed course
to be represented by an exit exam in the plan without term placement. If the
Coordinator rejects the request, the Advisor must assign the course to a valid
upcoming term; a rejected request cannot be resubmitted. An approved request can
also be followed by recording the exam result; only a recorded **Passed** result
removes the course from the remaining-course requirements, while a failed result
keeps it required and requires term placement before submission. Plans are
saved as private drafts owned by their creating Advisor. Only that
Advisor can view, update, or delete a draft; it is not shared with students,
Coordinators, or other Advisors.
Plan updates and deletions are allowed only while the plan remains a draft.
The Advisor can submit a final plan only after all remaining courses are
assigned to the next Winter, Spring or Summer term, except for one failed
course represented by an approved exit exam. Submitted plans are read-only
while awaiting a Coordinator decision. The Coordinator reviews submitted plans
in **Pending work** and must provide a response note when accepting or rejecting.
Acceptance is allowed only when all planned courses fit within the next three
upcoming terms (the one-year completion window); accepted plans remain
read-only. Rejection returns the plan to its creating Advisor as a private,
editable draft that can be corrected and resubmitted.
From a student's details page, the assigned Advisor can open that student's
draft or submitted plan. Coordinators can open a plan from student details only
after it has been submitted; private drafts remain unavailable to them.
Coordinators can also review the submitted plan's term assignments directly in
the **Graduation plan requests** section of **Pending work**.
Draft edits can move courses between terms or back to unassigned; a course
cannot be moved before a planned prerequisite, into a term when it is not
offered, or beyond a term's credit-hour limit. These constraints are checked by
the API when saving. A blank plan is created through
`POST /api/graduation-plans/:studentId/generate` (the path is kept from the
earlier generator; it no longer places courses), and there is no bulk
generation. Saving uses `PUT /api/graduation-plans/:studentId` with
`{ assignments: [{ courseCode, termKey }] }`, where an empty `termKey` leaves
the course unassigned. Exit-exam requests
and approved exam results use `POST /api/graduation-plans/:studentId/exit-exam`.
Plan submission uses `PUT /api/graduation-plans/:studentId` with
`{ status: "Submitted" }`; the Coordinator reviews exit-exam and graduation-plan
requests from the existing `GET /api/pending-work` dashboard. Graduation-plan
decisions use `PATCH /api/graduation-plans/:studentId` with
`{ graduationPlanDecision: { status: "Accepted" | "Rejected", responseNote } }`.

Backend verification: `cd server` then `npm test -- --runInBand tests/pendingWork.test.js`.
Full browser verification: `cd client` then `npm run test:pending-work`.
The browser suite launches the real API on 5003 and Vite on 5177, authenticates
real fixture users, and uses a disposable MongoDB on the project drive. It never
loads `server/.env` or accesses Atlas. Screenshots and failure traces are stored
under `client/test-results/pending-work`. Chrome is required by default; the
`SCHEDULE_QA_BROWSER` override also applies to this suite.

### Advising deadline reminders (Req 121)

Advisors and Coordinators receive a persistent pop-up notification before the
advising deadline for assigned schedules still open, including schedules not
started yet. The pop-up names the students, shows the deadline, and links to their
records. It appears on any signed-in staff page; homepages keep their original
layout. Dismiss marks the notification read so it stays dismissed after a reload.
The reminder is also available in the notification bell and Notifications page.
The pop-up is hidden while the Notifications page is open so it cannot cover the
notification's read controls. Advisors see
their current assignments; coordinators oversee all assignments to active advisors.
Processed schedules, unassigned students, inactive enrollment, and deactivated
accounts are excluded. The current student assignment takes precedence over an
older draft owner.

The backend checks on startup and hourly, delivering one in-app notification per
recipient per UTC day during the final seven days. MongoDB's unique sparse
`Notification.reminderKey` index prevents duplicates across restarts or concurrent
workers and preserves read state. Changing a deadline permits a new reminder.
Date-only deadlines include the whole UTC day, consistent with preferences.
Keep the backend running for automatic delivery; startup catches up for the current
day. Database access needs write and index-creation permissions.

The existing data model stores one advising draft per student rather than per
term, so reminders use the next future advising deadline, as preferences do.
The notification poll checks every 30 seconds while the tab is visible and when
the tab becomes visible again. `GET /api/advising-reminders` is restricted to
Advisor and Coordinator roles and returns today's unread reminder with its live
open assignments, or null. Expired, obsolete and already-read reminders do not pop up.

Run backend integration tests with `cd server` then
`npm test -- --runInBand tests/advisingReminders.test.js`.
Run the full browser flow with `cd client` then `npm run test:reminders`.
Install dependencies in both directories first. Tests use a disposable local
MongoDB from `mongodb-memory-server` (downloads a MongoDB binary on first use),
store temporary databases under `server/node_modules/.cache` on the project drive,
and explicitly clean them up after tests. They never load `server/.env` or connect
to Atlas. Browser tests launch the
real API on port 5002 and Vite on 5176 and require Chrome (or set
`SCHEDULE_QA_BROWSER` to another installed Playwright browser channel).

The end-to-end suite covers real login, automatic reminder delivery, role scope,
student navigation, processing/reopening, category filtering, dismiss/read persistence,
deduplication, non-homepage delivery, and responsive/keyboard behavior. Screenshots and
failure traces are saved under `client/test-results/reminders`.

### Schedule processing history (Req 123)

Coordinators and Administrators can open **Schedule history** from the sidebar
to see all advising students, or from an advising student's **Related pages** to
see only that student's activity. Both views are read-only, newest first, with
search, action and inclusive UTC date filters and 20 entries per page. Filters
are preserved in the URL. Each entry includes the student ID, action, schedule
version, staff full name, GUC email and role, UTC date/time and reopening reason.

Validated processing/reopening commands automatically append an identity snapshot
to the advising draft in the same atomic MongoDB update as its status and version.
Later staff renames, role changes or account deactivation do not rewrite these
entries. Every processing action creates the next version, starting at 1;
reopening refers to the version being revised. A pre-existing processed/reopened
draft without a version is treated as version 1. Opening or editing a draft does
not erase its lifecycle history. Reopening now requires a reason of 1–2000
characters; Advisors click **Reopen schedule** in student details and enter the
reason in a dialog. Confirming saves the reason; **Mark schedule processed**
then finishes the revised schedule using the existing processing action.

Earlier processing/reopening `WorkflowAction` records remain visible, labelled
as earlier events with current account details. Versions, reasons and identity
snapshots that were never recorded are explicitly shown as unavailable.
Normal-student processing is excluded. Only Coordinator/Administrator can read
`GET /api/schedule-history` and `GET /api/schedule-history/student/:studentId`;
no public history create/edit/delete endpoint exists. Existing command permissions
remain unchanged (Administrators have viewing access).

Run backend integration tests with `cd server` then
`npm test -- --runInBand tests/scheduleHistory.test.js`.
Run real browser tests with `cd client` then `npm run test:schedule-history`.
The browser suite uses the real API on 5004, Vite on 5178 and a disposable MongoDB
on the project drive. It never reads `server/.env` or connects to Atlas, and cleans
up its database after the run. Chrome is the default browser; `SCHEDULE_QA_BROWSER`
can override its channel. Screenshots and failure traces are saved under
`client/test-results/schedule-history`.

### Schedule history filters, search and export (Reqs 124–126)

1. **Action and date filters (124):** choose Processed, Reopened or All actions,
   with either or both UTC date boundaries. Both boundary dates are inclusive.
   Reversed ranges show an inline error; the API also validates dates and actions.
2. **Search (125):** enter a student ID, staff member's full/partial name or GUC
   email. Matching ignores case and surrounding whitespace, treats search text
   literally, and combines with the date/action filters. New events search the
   identity snapshot captured when the action occurred. Clear filters resets the
   search, action, dates and page; URLs retain the selected filters on reload.
3. **CSV export (126):** use **Export CSV** in the Activity log. It downloads all
   matching records across every page, retaining the selected student's scope and
   current search/action/date filters, in the same newest-first order. The button
   explains this scope, shows progress, disables empty exports and supports retry
   after failure. Navigating away cancels an unfinished export.

The export includes all displayed history fields plus a record-source column
distinguishing captured snapshots from earlier records with current account
details. Missing historical fields retain their explicit unavailable labels.
CSV uses UTF-8 with a BOM, ISO UTC timestamps, quoted fields and preserved
multiline reasons. Formula-like values are prefixed with an apostrophe so that
spreadsheet applications treat them as text.

Authenticated CSV endpoints are `GET /api/schedule-history/export` and
`GET /api/schedule-history/student/:studentId/export`. They share the list's
validation, scope and Coordinator/Administrator authorization. Exports ignore
pagination and stream database results in batches. Use the same backend and
browser verification commands documented above for requirement 123.

## Contribute
Issues and pull requests are welcome. Branch from `main` as `feature/<name>` or `ui/<name>`, keep each
change small, and run the server tests and `npm run build` in `client` before opening a pull request.
For front-end work, read `AGENTS.md` (design system and link-safety rules) and `client/UI_GUIDE.md`
first. Good places to help: phone layouts, a lint setup, and more Playwright coverage.

## Credits
- [React](https://react.dev), [Express](https://expressjs.com), [Mongoose](https://mongoosejs.com) and
  [MongoDB](https://www.mongodb.com/docs/) documentation
- [Stripe testing docs](https://docs.stripe.com/testing) and the
  [Google Calendar API guides](https://developers.google.com/calendar/api/guides/overview)
- [Jest](https://jestjs.io) and [Playwright](https://playwright.dev) documentation
- The Zodiak typeface by Indian Type Foundry, via [Fontshare](https://www.fontshare.com)

## License
This project is licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0),
as required because it uses Stripe. The Stripe Node library itself is MIT-licensed, and the Zodiak
font is used under the ITF Free Font License from Fontshare.
