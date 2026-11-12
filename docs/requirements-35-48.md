# Requirements 35–48: schedule requests

## Where to find the features

- Normal Student → Swap schedule (`/normal-student/swap`): submit one request for multiple desired groups, browse anonymous eligible requests, confirm a complete exchange, inspect history, withdraw an open request.
- Advising Student → Slot-change requests (`/advising-student/slot-changes`): select one actual assigned session, supply an optional preference, view responses, withdraw a pending request.
- Advisor / Coordinator → Slot-change requests (`/advisor/slot-changes`, `/coordinator/slot-changes`): search, combine filters, open details, compare exact replacement slots and approve/reject with an optional note.

## Requirement mapping

| Requirement | Implementation |
| --- | --- |
| 35 | Server-derived current group/timetable, multiple desired groups, deadline and one-open-request uniqueness |
| 36 | Same term and exact registered course-code set, desired-group membership, processed schedules, anonymous allowlisted response |
| 37 | Revalidate and atomically exchange both groups and every assigned lecture/tutorial/lab; subjects and registration identities remain unchanged |
| 38 | Own submitted/completed history with Open, Completed, Withdrawn and Expired states |
| 39 | Owner-only conditional withdrawal of Open requests |
| 40 | Request one existing assigned session of a complete Ready for Student Review draft before its advising deadline; optional preference does not assign a destination |
| 41 | Student-owned list and details, staff response and approved exact replacement |
| 42 | Conditional Pending-only withdrawal |
| 43 | Current assigned Advisor scope; Coordinator sees all advising students |
| 44 | Case-insensitive literal search over student ID, full name and course code |
| 45 | Combined status, current Advisor, course and inclusive UTC submission-date filters |
| 46 | Details button opens the chosen record without clearing the current results |
| 47 | Current session, exact same-component alternatives, remaining seats and cross-course/component clash explanations |
| 48 | Recheck deadline/state/assignment/capacity/clashes, update draft and matching registrations plus counters atomically, retain Ready for Student Review, save response |

## Database and teammate integration

Atomic exchanges and approvals use MongoDB transactions: use Atlas or a MongoDB replica set. A standalone local MongoDB is insufficient for these commands. No production data is seeded or migrated by this change.

New `ScheduleSwapRequest` indexes enforce one Open request per student. The slot-request index enforces one Pending request per draft/current-slot pair. Keep automatic Mongoose index creation enabled, or have the database administrator create the declared indexes before deployment.

The slot-assignment feature (requirements 75–76, outside this change) must save exact `assignedSlots` IDs on each `AdvisingScheduleDraft.courses` entry and maintain `CourseOffering.slots.assignedCount` for those reserved assignments. This change adds the draft field so those assignments persist. For existing ready schedules whose assignments were saved in `CourseRegistration`, the controller can read matching registrations from that same draft term. It never infers an assignment from all available offering slots. A draft with missing assignments is shown as unavailable with a clear explanation.

Older slot requests without a draft/offering/current-slot reference remain visible and may be rejected or withdrawn; they cannot safely be approved. The student must submit a new request from an assigned ready schedule.

Students select no destination slot when requesting a change. Staff select the exact alternative during approval. Whole-schedule swaps do not require empty seats because the two students exchange assignments in the same course offerings; occupancy is unchanged. Full groups remain selectable.

Expiry is evaluated on request/history listing, submission and withdrawal; completion always checks the live deadline again. Both participants' own open requests are resolved when an exchange completes: the accepted request becomes Completed and the accepting student's other open request becomes Withdrawn.

Notifications run after a successful transaction. A notification failure is logged and does not turn an already committed schedule change into a reported failure. Existing notification delivery has no retry queue.

## API

- `GET /api/schedule-swaps/eligible`: current processed schedule and destination options.
- `POST /api/schedule-swaps`: `{ desiredGroupIds: [...] }`.
- `GET /api/schedule-swaps/requests`: anonymous eligible open requests.
- `PATCH /api/schedule-swaps/:requestId/complete`: accepts another student's request.
- `GET /api/schedule-swaps/history`: own submitted/completed history.
- `PATCH /api/schedule-swaps/:requestId/withdraw`.
- `GET /api/schedules/slot-change-context`: own ready advising schedule and exact assigned slots.
- `POST /api/schedules/slot-change-requests`: `{ courseCode, currentSlotId, preferenceNote? }`.
- `GET /api/schedules/slot-change-requests`: optional `search`, `status`, `advisor`, `course`, `from`, `to`, `studentId`.
- `GET /api/schedules/slot-change-requests/:requestId`.
- `PATCH /api/schedules/slot-change-requests/:requestId/withdraw` (DELETE alias retained).
- `PATCH /api/schedules/slot-change-requests/:requestId/decision`: `{ decision: 'Approved' | 'Rejected', replacementSlotId?, responseNote? }`.

The old `{ targetGroupId, status: 'completed' }` shortcut is deliberately rejected. Only the normal student owning a processed schedule can accept another eligible student's request.

## Repeat verification

From `server`: `npm test -- --runInBand tests/scheduleRequests.integration.test.js tests/scheduleSwaps.test.js`.

From `client`: `npm run build`, then `node node_modules/@playwright/test/cli.js test tests/schedule-requests.spec.js`.

Integration tests use a disposable replica set and never load `server/.env`. Browser tests use intercepted fixture responses, not a production account. These test different layers; the browser suite does not prove live deployment configuration or the teammate-owned slot-assignment flow.
