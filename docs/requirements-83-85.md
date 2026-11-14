# Requirements 83–85: extra-hours requests

## Where to find the features

- Advisor → Advising students → a student → **Request extra hours** (`/advisor/students/:studentId/extra-hours-request`). The draft schedule's "Term and credit hours" card links to the same page. The Advisor ticks courses, sets the hours for each, checks the itemized cost and sends the request (req 83).
- Coordinator → **Extra-hours requests** in the sidebar (`/coordinator/extra-hours-requests`): every request with its student, requesting Advisor, courses and hours, eligibility, total cost, decision, settlement status and submission date (req 84). The search box finds requests by student ID (req 85). The request code opens the full details (`/coordinator/extra-hours-requests/:id`).

## Rules (req 83)

The request is made for the term of the student's draft schedule, so the student needs an open draft (`Draft`, `Reopened` or `Pending Approval`).

| Rule | How it is checked |
| --- | --- |
| Probation students cannot receive extra hours | Same probation test as the allowance (req 59). The form explains it and the API answers 403 |
| Nobody may exceed 34 total hours | Limit after the request = allowance + extra hours already approved or requested for the term + requested hours |
| Not graduating within one year: at most 3 hours above the standard allowance | Maximum = min(34, standard allowance + 3) |
| Graduating within one year: up to 34 hours | Maximum = 34 |
| Repeated-course hours cost EGP 1,000; new-course hours EGP 800 | A course is repeated if the student failed or did not attend it before (all mandatory courses are). The model calculates prices, subtotals and the total, so browser values are ignored |

- **Courses that can be requested:** offered mandatory courses and eligible other courses (the same lists as the draft schedule page, from `buildContext`) that are not in the draft yet and not in another live request.
- **Hours per course:** an item asks for 1 to the course's credit hours. Example: a 4-hour course with 2 hours left in the allowance needs 2 extra hours. The form pre-fills each course with the hours that do not fit.
- **Graduates within one year:** every remaining required course fits into the next Winter, Spring and Summer terms. This uses the graduation-plan planner (req 103) with the 34-hour maximum as the term limit.
- **Hours already approved or requested:** live requests (Pending, or Approved and not cancelled or refunded) for the same term. Hours that are already active are compared with the draft's `approvedExtraHours` so they are not counted twice.

Every check is saved on the request in `eligibility` (`notes` holds the readable checks), so the Coordinator sees exactly what was checked when it was sent.

## API

| Method and path | Who | Purpose |
| --- | --- | --- |
| `GET /api/extra-hours-requests/options/:studentId` | Advisor (own students) | Request form: term, hours, eligibility, requestable courses with prices, blockers and earlier requests. `:studentId` is the database id or the GUC student ID |
| `POST /api/extra-hours-requests` | Advisor (own students) | Body `{ studentId, items: [{ courseCode, hours }], note? }`. Returns 201 with the saved request; 400 with `errors` keyed by course code, or a failed eligibility check; 403 for probation; 409 without an open draft |
| `GET /api/extra-hours-requests?search=&student=` | Coordinator; Advisor (only their own requests) | List, newest first. `search` matches student IDs (part of an ID, comma-separated for several) |
| `GET /api/extra-hours-requests/:id` | Coordinator; Advisor (own) | One request with its history |

## Notes for the next extra-hours requirements

- `items[].creditHours` is the number of that course's hours requested as extra hours, not the course's full credit hours.
- New requests start with `decision.status: 'Pending'`, `settlement.status: null` and `hoursActive: false`. The first history entry is `Submitted` with the Advisor's optional note.
- Req 87 (approve or reject): rerun `checkEligibility` from `server/src/utils/extraHoursRules.js` at approval time, since the draft may have changed.
- Reqs 91–92 (activation): when the hours become active, also add `requestedHours` to the draft's `approvedExtraHours`; the draft validator reads that field.
- Not part of this change: notifying the Coordinator of a new request (req 120), showing pending requests on the pending-work dashboard (req 122), and filters on the Coordinator list (req 86).

## Tests

- `server/tests/extraHoursRules.test.js`: every eligibility rule, requestable courses and item validation.
- `server/tests/extraHoursRequests.test.js`: the four endpoints, including roles, probation, both maximums, duplicates and search.

Run them with `npx jest tests/extraHoursRules.test.js tests/extraHoursRequests.test.js` in `server/`.
