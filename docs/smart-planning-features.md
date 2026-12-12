# Smart planning features

Five additions that plan ahead from records the system already keeps. None of them changes a
schedule, a grade or a request by itself: each one shows a calculation, and anything it saves
goes through the same checks as doing it by hand.

| Feature | Who | Where |
|---|---|---|
| Smart draft builder | Advisor, Coordinator | Draft schedule page, "Suggest timetable" |
| Term demand planner | Administrator | Demand planner |
| GPA planner and probation watch | Students; Advisor, Coordinator | GPA planner; Probation watch |
| Graduation roadmap | Students; Advisor, Coordinator | Graduation roadmap; a student's page, "Graduation roadmap" |
| Request turnaround tracker | Coordinator | Request turnaround |

## 1. Smart draft builder

`GET /api/students/:studentId/draft-schedule/suggestions` returns up to three clash-free
timetables for the courses in an editable draft, each with the preferences it meets
("Meets 4 of 5 preferences"). Rules live in `server/src/utils/timetableSuggestions.js`.

- A group is offered only if it has every session the course needs, none of them overlap, and
  each has a free seat (or the draft already holds it).
- Every combination is tried when there are few enough, so the options are the true best ones.
  Past 150,000 search steps a beam search takes over and the answer says `truncated: true`.
- Options are ranked by unmet preferences (earlier preferences weigh more), then fewer days on
  campus, then less idle time between classes.
- Nothing is saved. "Use option" sends the option to `PUT .../draft-schedule/slots`, which
  reserves the seats and re-checks clashes and capacity.

Preference meaning: a preferred day needs at least one class that day; an avoided day or day off
needs none; a preferred time range needs every class (on that day, if one is named) inside it; an
avoided time range needs no class overlapping it; a preferred group needs the matching course
and session type in that group.

## 2. Term demand planner

`GET /api/offerings/demand/term/:termId` (rules in `server/src/utils/termDemand.js`). For each
course, the students who need it are counted once each:

- **placed**: registered in the term's offering, or the course is in their open draft;
- **repeating**: their latest result in it is failed or unattended and it is offered that season;
- **due this term**: a required course of their major whose recommended semester they have
  reached, with prerequisites passed. For a later term students count one semester further on
  and courses they are taking now count as passed. Summer and past terms have no such demand.

Seats are those of the scarcest session type, since every student needs a seat in each type; a
type that meets twice a week uses two slot seats per student. Groups that have students, are at
most half full and fit into one another are listed as merge candidates, as long as everyone would
still have a seat. `POST /api/offerings/:id/slots` adds a group with the same validation and
clash checks as editing a slot.

## 3. GPA planner and probation watch

Students pick the grade they expect in each course they are taking now. The projection
(`server/src/utils/gpaProjection.js`) runs the same `calculateGpa` as the recorded GPA, so a
passed retake replaces the earlier F. A GPA of exactly 3.7 is probation. "What you need" is the
worst grade that, earned in every course still without an expected grade, ends below 3.7; if
even A+ is not enough it says so and gives the best reachable GPA.

- `GET /api/gpa-planner/me`, `POST /api/gpa-planner/me/preview` (no save), `PUT /api/gpa-planner/me`.
- Saved plans are stored in the new `GpaPlan` collection (one per student). The recorded GPA and
  standing are never changed.
- `GET /api/gpa-planner/watchlist`: students whose GPA or saved projection is within 0.5 of
  3.7, closest first. An Advisor sees their own assigned students; a Coordinator sees everyone.

## 4. Graduation roadmap

`GET /api/graduation-roadmap/me` and `/student/:studentId` (rules in
`server/src/utils/graduationRoadmap.js`). Required courses are drawn by recommended semester
with their prerequisite links, coloured passed, in progress, failed, remaining or not required.

The graduation term comes from the existing graduation-plan generator
(`buildGraduationPlan`), using the student's standard credit-hour allowance. For each course
the plan is built again as if the course were failed and retaken in a later term; the
difference is the delay. `buildGraduationPlan` gained one optional argument, `notBeforeTerm`,
and behaves as before without it. Summer terms are skipped when counting the delay unless
graduation lands in one. The page lists the assumptions it made.

## 5. Request turnaround tracker with auto-escalation

`GET /api/turnaround` measures how long requests wait at each step, from timestamps that are
already recorded (rules in `server/src/utils/turnaround.js`, targets in
`server/src/constants/turnaround.js`):

| Request | Step | Target |
|---|---|---|
| Extra-hours request | Coordinator decision; Student payment choice | 48 h; 72 h |
| Mandatory-course removal, exit-exam request, financial reversal | Coordinator decision | 48 h |
| Slot-change request | Advisor decision | 48 h |
| Graduation plan | Coordinator review | 72 h |
| Advising schedule | Student review; Advisor processing | 72 h; 48 h |

A pending request past its target is escalated: every active Coordinator gets one
"Overdue request" notification. The server checks every hour (started with the reminder
scheduler in `src/index.js`), and `POST /api/turnaround/escalate` runs the check on demand. Each
notification has a unique `reminderKey` (`turnaround:<step>:<request>:<coordinator>`), so a
request is escalated once however often the check runs.

For a demo, `node scripts/seedTurnaroundDemo.js` (from `server/`, after the normal seed) adds two
pending requests dated five and three days ago; `--remove` deletes them again.

## Tests

- `cd server && npx jest tests/smartPlanningRules.test.js tests/smartPlanningApi.test.js`
- `cd client && npx playwright test tests/smart-planning.spec.js --output=test-results/smart-planning`
