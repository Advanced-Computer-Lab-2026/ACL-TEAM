# University Schedule Management System

## Motivation
## Build Status
## Code Style
## Screenshots
## Tech/Framework Used
MERN stack: MongoDB, Express, React (Vite), Node.js
## Features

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

Google Calendar connection and schedule synchronization (requirement 116):
[backend setup, API contract, and implementation guide](docs/google-calendar-backend.md).

## Tests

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

Advisors can open **Graduation plans** to generate or refresh plans for every
student assigned to their own account. Plans include all outstanding required
courses, use each course's catalogue offering seasons, place prerequisites in
earlier terms, and enforce the student's current standard/probation credit-hour
allowance plus any approved extra hours applicable to that term. Current-term
courses may satisfy later prerequisites; the plan labels those placements as
conditional on passing the current courses. Elective catalogue options are not
treated as required courses.

Plans are saved per student and advisor. A plan that cannot place every course
is reported with its blocking prerequisite, offering, or credit-hour constraint
instead of saving a partial plan. An advisor may record one failed course's exit
exam result for their assigned advising student. Only a recorded **Passed**
result removes that specific unresolved failed course from the remaining-course
plan; a failed result keeps it scheduled. Plan generation is available through
`POST /api/graduation-plans/mine/generate`; exit-exam results are recorded at
`POST /api/graduation-plans/:studentId/exit-exam`.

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

## Contribute
## Credits
## License
