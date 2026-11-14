# Requirements 86, 87, 95 and 97: deciding and following extra-hours requests

Builds on requirements 83–85 (`docs/requirements-83-85.md`).

## Where to find the features

- **Req 86 (Coordinator):** Extra-hours requests → **Search and filters**. Filter by requesting Advisor, Coordinator decision, settlement option and settlement status. The filters combine with each other and with the student-ID search, and the Advisor list only holds Advisors who have made requests.
- **Req 87 (Coordinator):** open a Pending request → **Decision** card. Choose Approve or Reject and write a response note; both are required. The Advisor and the student see the note.
- **Req 95 (all three roles):** every request page has a **Status and decision history** card. It shows the decision, response note, who decided and when, the settlement option and status, whether the extra hours are active, and every step with its date, who did it and the note. Below it, **Payments and deferred charges** lists the records behind the settlement status.
  - Coordinator: Extra-hours requests → a request code.
  - Advisor: new sidebar item **Extra-hours requests** (`/advisor/extra-hours-requests`) → a request code. Request codes on the per-student request form link there too.
  - Advising Student: new sidebar item **Extra hours** (`/advising-student/extra-hours`) → a request code.
- **Req 97 (Advising Student):** Extra hours → **Payment and deferred-charge history**. Every payment attempt and deferred charge, newest first, with the date, request, settlement option (method or installment), amount, reference and status.

## How approval works (req 87)

Approval confirms the eligibility rules and the itemized cost, so the server checks them again before approving. The draft, the student's standing or other requests may have changed since the request was sent. Approval is refused (409, with the reasons in `problems`) when:

- the student is now on probation, or
- the limit would now go above the maximum (other live requests count; this request is not counted twice), or
- the student has no open draft, or the draft is now for another term, or
- a requested course is now in the draft or can no longer be taken this term.

A refused request can still be rejected.

On approval:
- the confirmed checks replace the saved `eligibility`
- `decision` becomes Approved with the note
- `settlement.status` becomes **Awaiting Payment Choice**
- two history entries are added: `Approved` and `Awaiting Payment Choice`

Approval does **not** activate the hours, touch the draft or add courses; that happens after payment or deferral (reqs 91, 92).

A rejection saves the decision and a `Rejected` history entry; the settlement stays empty. Either way:
- the student is notified (`notifyExtraHoursDecision`)
- the decision is logged as a workflow action of kind `approval`
- the update only applies while the request is still Pending, so two Coordinators cannot both decide it

## Privacy

The Advisor's note on submission is written for the Coordinator, so the API leaves it out for students (the form says so). Students also do not see the eligibility card.

## API

| Method and path | Who | Purpose |
| --- | --- | --- |
| `GET /api/extra-hours-requests?search=&advisor=&decision=&settlementOption=&settlementStatus=` | Coordinator; Advisor (own requests); Advising Student (own requests) | List with filters (req 86). Unknown values give 400 with `errors` per filter. The response includes `filterOptions`, with `advisors` for Coordinators only |
| `POST /api/extra-hours-requests/:id/decision` | Coordinator | Body `{ decision: 'Approved' \| 'Rejected', note }` (req 87). 400 with `errors`; 409 when not Pending, when approval is refused (`problems`) or when someone decided first |
| `GET /api/extra-hours-requests/:id` | Coordinator; Advisor (own); Advising Student (own) | Returns `{ request, records }`: the request with its history and the request's payment attempts and deferred charges (req 95) |
| `GET /api/financial-records/mine` | Advising Student | The student's own payments and deferred charges (req 97) |

## Notes for the next extra-hours requirements

- **Settlement (reqs 90–94, 102):** whenever `settlement.status` changes, also push a history entry whose `action` is the new status (`Paid`, `Deferred to Next Installment`, `Failed`, `Cancelled` or `Refunded`) with a short note such as the reference. The status history then shows it with the right colour.
- **Req 88:** the student's request page (`/advising-student/extra-hours/:id`) already shows the courses, hours, price per hour, subtotals and total. The payment choice (req 90) can be added there for requests that are Awaiting Payment Choice.
- **Req 96 (withdraw):** set `decision.status` to `Withdrawn` and push a `Withdrawn` history entry; every page already shows it.
- **Old test button:** the "Approve extra hours (+2h)" button on the Advisor's student page (`studentDetailsController.decideExtraHours`, a notification test) adds hours on approval, which req 87 does not allow. The team may want to remove it now that the real decision exists.

## Testing with sample data

`node scripts/seedFinancialRecordsDemo.js` in `server/` (from reqs 98–100) adds approved requests with payments and deferred charges for the first five advising students. Log in as one of them to see the Extra hours page and the status histories. `--remove` deletes them again.

## Tests

- `server/tests/extraHoursRequests.test.js`: filters, approve and reject (including the re-check, concurrency and notifications), student and Advisor access, and redaction.
- `server/tests/myFinancialRecords.test.js`: the student's payment history.
