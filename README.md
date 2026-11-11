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
## Contribute
## Credits
## License
