# Schedule verification — requirements 31 and 49

Verified on 2026-10-08 using Jest/Supertest, headless Chrome and Microsoft Edge, and the running local API. Browser cases use isolated fixtures except the explicitly named live tests. Live checks log in with the project's published seeded test accounts and perform schedule reads; they do not seed or update records.

## Results

| Check | Result |
| --- | --- |
| Complete server regression suite | 199 passed across 15 suites, including 46 schedule API cases |
| Chrome schedule browser suite | 36 passed |
| Edge schedule browser suite | 36 passed |
| Read-only running API checks | 29 passed across all five roles |
| Chrome live student schedule/PDF flows | 2 passed: Normal Student and Advising Student |
| Edge live student schedule/PDF flows | 2 passed: Normal Student and Advising Student |
| Production client build | Passed |
| Git whitespace check | Passed |

## Conditions covered

| Area | Cases |
| --- | --- |
| Authentication | Missing, invalid, expired and revoked tokens; inactive signed-in accounts |
| Role access | Both students' own schedules; students denied another student's schedule; assigned advisors allowed; unassigned advisors denied; coordinators and administrators allowed both student types |
| Student lookup | Database ID, student ID, case-insensitive email, trimmed identifiers, malformed identifiers, missing users, nonstudent users and inactive target students |
| Current term | No terms, past/future terms, empty registrations, exact start/end timestamps, inclusive date-only final day, following-day exclusion and overlapping calendars |
| Schedule contents | Code/name, assigned lecture/tutorial/lab groups, times and locations; unassigned groups, dropped registrations, other students and other terms excluded |
| Missing/inconsistent records | Deleted offerings/courses, stale assigned IDs, empty assignment lists and inconsistent offering terms |
| Page states | Loading, server errors, network errors, missing optional profile details and delayed responses after switching students |
| Weekly layout | Saturday through Friday, five standard slots, all empty days marked Free, Friday off, unusual stored times retained with their actual recorded times |
| Responsive layout | 375, 768, 1366 and 1920 px wide; no horizontal page scrolling; full ordinary weekly grid fits the tested desktop viewports |
| Print eligibility | Assigned legacy schedules without a status and explicit Processed schedules enabled; explicit Draft/Pending/Rejected and no assigned sessions disabled |
| Print action | Both students call the browser print action directly; staff views omit the self-service button; no orientation prompt |
| PDF output | One A4 landscape page; only timetable and student summary; no sidebar/course list; normal, mobile, long-name and dense overlapping-session cases; screen layout restored afterward |
| Live data | Both students' returned current-course times and locations equal their registered-course data; staff reads match the student's own schedule; actual student PDFs are one page |

## Failures found and fixed

- A date-only term end stopped being current at midnight, hiding the schedule during its final day.
- Inconsistent registrations could expose an offering from another term.
- Sessions starting more than 30 minutes from a standard period disappeared from both the weekly grid and printed timetable.
- Print was enabled for unprocessed schedules and courses with no assigned sessions.
- The grid slightly exceeded the tested 1366 × 768 desktop viewport.
- Dense schedules and a live Normal Student schedule could span multiple print pages. The print view is now measured before printing and scaled to the available A4 landscape area.

Stored nonstandard times are shown explicitly alongside their placement in the nearest standard period. Legacy seeded schedules have no schedule-status field; they count as processed only when sessions are assigned. An explicit unprocessed status takes precedence.

## Repeat the checks

From `server`:

```powershell
npm.cmd test -- --runInBand
node scripts/checkScheduleReadOnly.js
```

From `client` (Google Chrome must be installed):

```powershell
npm.cmd run test:schedule
npm.cmd run test:schedule:live
npm.cmd run build
```

The live commands require the local API on port 5000 and the existing seeded accounts. They do not reset the database. `SCHEDULE_QA_API` and `SCHEDULE_QA_PASSWORD` may override the API URL and seed-test password. Browser tests run their own client on port 5174.

To repeat in Edge:

```powershell
$env:SCHEDULE_QA_BROWSER = 'msedge'
node node_modules/@playwright/test/cli.js test tests/schedule.spec.js tests/schedule.live.spec.js --output=test-results/edge
Remove-Item Env:SCHEDULE_QA_BROWSER
```

PDFs and print-preview images are generated under `client/test-results/` and ignored by Git. Chrome fixture results use `test-results/schedule`; Chrome live results use `test-results/live`; Edge uses `test-results/edge`.

## Limits

These checks cover the listed conditions rather than every possible input or device. PDF pagination and print layout are automated; sending paper to a physical printer and interacting with the operating system's print dialog require a manual check. Browser or printer overrides to paper size, margins or scale can change pagination. Extremely dense schedules are scaled down, reducing text size.
