# Manual acceptance testing with the existing accounts

Prepared against the configured MongoDB **test** database on 13 November 2026. No students or staff accounts are added. Use your existing credentials; passwords, roles, account activation and advisor assignments are preserved.

The preparation script is `server/scripts/populateManualTestingData.js`. It creates a private backup and journal outside the repository before changing data. Existing graded attempts and lifecycle entries are retained. The script adjusts the demonstration academic timeline to the catalogue's offering seasons, adds Mariam's successful Physics retake, recalculates GPA using the application's calculator, and retires superseded ungraded registrations without deleting them. Historical offerings created for these records are unpublished.

Current term: **Winter 2026/2027**. Advising and swap deadlines are **18 November 2026, 23:59 UTC**. Notifications become time dependent after that date. New complete timetable groups use **31–33**; group **34** is a single parallel session for slot-change testing. EDPT 201 group **39** is a one-seat session genuinely occupied by Omar, providing a full alternative for Hana. Existing offering slots and templates remain available.

## Accounts and starting situations

Open pages through the sidebar and student-directory links. Student detail URLs use database IDs; searching the university ID below is easier than constructing a URL.

| Account | Role / assignment | What to test |
| --- | --- | --- |
| `admin@guc.edu.eg` | Administrator | Students, terms, catalogue, offerings, global/student history, profile |
| `coordinator@guc.edu.eg` | Coordinator | Pending work, history/export, mandatory removals, slot requests, templates, reminders |
| `laila.mansour@guc.edu.eg` | Advisor: Omar and Nour | Reopened drafts, approved removal, deadline reminder |
| `marawan.moawad@guc.edu.eg` | Advisor: Salma and Karim | An open draft, a processed schedule, graduation plans |
| `heba.fawzy@guc.edu.eg` | Advisor: Fady and Farah | Review-ready retake, approved slot change, inactive-enrollment edge case |
| `tamer.sobhy@guc.edu.eg` | Advisor: Hana | Pending, rejected and withdrawn slot requests; reminder |
| `dina.ragab@guc.edu.eg` | Advisor: Ahmed and Mostafa | Ahmed's pending removal, Mostafa's processed schedule, reminder and genuine history |

| Student / account | Major / semester | Starting situation | Credit limit |
| --- | --- | --- | --- |
| Omar Hassan, **64-20001**, `omar.hassan@student.guc.edu.eg` | CS / 5 | Reopened draft after two actual processing/reopening cycles; EDPT 201 retake plus eligible semester-5 courses. Student timetable remains hidden until marked ready again. | 23 |
| Salma Adel, **64-20002**, `salma.adel@student.guc.edu.eg` | CS / 7 | Open draft with failed PHYSp 301 and eligible semester-7 courses. Mixed-case course-code editing has an existing application defect; see below. | 21 |
| Fady monir, **64-20003**, `fady.monir@student.guc.edu.eg` | DMET / 6 | Ready for Student Review; Winter MATH 501 retake while awaiting Spring semester-6 courses. An approved request moves one session to group 34. | 23 |
| Ahmed Tarek, **64-20005**, `ahmed.tarek@student.guc.edu.eg` | CS / 9 | Reopened draft; MATH 501 removal request awaits Coordinator action. | 18 |
| Nour Ibrahim, **64-20006**, `nour.ibrahim@student.guc.edu.eg` | DMET / 9 | Reopened draft; Coordinator-approved MATH 501 removal. The removed current registration is retired and its graded attempt retained. | 18 |
| Karim Mostafa, **64-20007**, `karim.mostafa@student.guc.edu.eg` | CS / 10 | Processed Winter retakes and electives; previous lifecycle history retained. Existing wallet balance **EGP 2,200** and its three ledger entries are preserved. | 18 |
| Farah Emad, **64-20008**, `farah.emad@student.guc.edu.eg` | DMET / 4 | Open Winter EDPT 201 retake draft; enrollment remains inactive. Excluded from deadline reminders. Account activation is unchanged. | 26 |
| Hana Wael, **64-20009**, `hana.wael@student.guc.edu.eg` | CS / 3 | Ready for Student Review with a pending EDPT 201 slot request; rejected and withdrawn requests also exist. Processing is blocked by the pending request. | 26 |
| Mostafa Saeed, **64-20010**, `mostafa.saeed@student.guc.edu.eg` | DMET / 10 | Processed Winter retakes/electives. Earlier approved MATH 501 mandatory exemption and rejected CSEN 701 removal are retained. MATH 501 is voluntarily selected rather than mandatory. | 18 |
| Mariam Sherif, **64-20004**, `mariam.sherif@student.guc.edu.eg` | DMET / 7, Normal | Complete processed QA group 31 schedule. Original unattended Physics attempt plus a later successful retake; GPA recalculated without changing her Normal role. | 28 |
| Rana Khaled, **64-30001**, `rana.khaled@student.guc.edu.eg` | CS / 3, Normal | Complete processed QA group 31 schedule; open request to group 32. | 34 |
| Ziad Amr, **64-30002**, `ziad.amr@student.guc.edu.eg` | DMET / 5, Normal | Complete processed QA group 31 schedule; withdrawn swap request in history. | 30 |

All nine existing advising students meet this application's probation threshold. Credit limits use the German GPA scale: **3.7 or higher means probation**, with a 25% reduction rounded up. No extra hours have been approved for them. Even-semester students can take Winter retakes now; their regular even-semester subjects belong in the next Spring, not the current Winter.

## Requirements 121–126: test these first

| Requirement | Account / page | Actions | Expected result / blocked case |
| --- | --- | --- | --- |
| **121 — deadline popup** | Coordinator Home; then each Advisor's Home | Sign in and wait for notifications to load. Inspect the floating reminder and its student links. | Coordinator sees six active open advising schedules; each Advisor sees only their assigned open schedules. Processed Karim/Mostafa and inactive-enrollment Farah are excluded. Dismiss marks the reminder read; it should stay dismissed after reload. After all an Advisor's open schedules are processed, that Advisor should have no popup. |
| **122 — pending-work dashboard** | Coordinator → **Pending work** | View all students; group by student type, request type and Advisor. Search an ID. Select **Awaiting action** and follow a task link. Clear filters. | Existing normal/advising students appear with derived statuses and blocking steps. Rana has an open swap; Ziad has a withdrawal; Hana has a pending slot request; Ahmed has a pending removal; other students show drafts/review/processing states. No manual status editor should appear. Full completed-swap/payment coverage is constrained as explained below. |
| **123 — automatic history** | Coordinator or Administrator → **Schedule history**; also Students → Omar → history | Inspect global entries, then the selected student's entries. Open Karim's processed schedule as his Advisor and use **Reopen schedule**; enter a meaningful reason, validate, mark ready and process again. | Global history includes all advising students with recorded actions; student history contains only that student. New entries capture real staff name/email/role, student ID, action, UTC time, reason and version automatically. Editing does not increment the version; processing creates the next version; reopening refers to the version being revised. Blank reopening reasons must be refused. |
| **124 — action/date filter** | Same history page | Choose **Reopened**. Set both UTC dates to **2026-11-13**. Try an older date range, clear filters, then try From later than To. | Only matching actions in the inclusive range appear. Earlier retained events provide another date. Invalid date order displays an error. |
| **125 — search** | Same history page | Search **64-20001**, then **Laila**, then **laila.mansour@guc.edu.eg**. Combine with Reopened. Search a nonexistent ID. | Student ID, full staff name and email searches return only matching entries. A nonexistent value shows an empty result, not unrelated history. |
| **126 — filtered export** | Same history page | Apply Reopened + Laila, click **Export CSV**, and inspect the file. Clear filters and export the full history. | CSV follows the active filters and includes all matching pages. Full history has more than one 20-row page. No unrelated processed entries should appear in the filtered export. Student-specific export remains scoped to that student. |

The preparation leaves reminders unread for your manual test. Viewing them is safe; dismissing them changes their read state, as intended. Manual actions alter the starting situations above, so test the initial displays before deciding requests or processing additional schedules.

## Other implemented features

| Requirements / feature | Account and page | Test and expected outcome |
| --- | --- | --- |
| **1, 3, 4** — login, logout, profile | Each existing account; Profile | Use existing credentials. Check role, identity and student fields. Log out and revisit a protected page: login is required. Preparation does not change any password. |
| **2** — password reset | Login → reset | UI exists, but no OTP email was triggered during preparation. An actual delivery test requires your deliberate action. |
| **5, 117, 119, 120** — notifications | Relevant user's Notifications | Actual review, processing/reopening, swap and slot-decision actions generate in-app notifications. Hana sees her request decisions; Fady sees approval; Tamer receives submission/withdrawal notices. Some notification categories depend on unimplemented flows and cannot be manufactured as completed events. |
| **6–9, 50–54, 59, 61** — directories and academic details | Coordinator Students; Advisor Advising students | Search IDs/emails, combine filters, open details/history/mandatory courses. Confirm semester, assigned Advisor, GPA, remaining courses, failed attempts and credit allowance. See the mandatory-candidate defect below. |
| **10** — activation | Administrator Students | Existing accounts can be inspected. If testing deactivation, deliberately choose and later restore an account yourself; preparation preserves activation. |
| **11–15** — Advisor membership/assignment | Coordinator Advisors; student Profile/Home | All five Advisors and existing assignments are populated. Check the assigned Advisor from the student's side. Membership/reassignment may send external email, so preparation did not invoke these mutation endpoints. |
| **16–17** — terms/deadlines | Administrator Academic terms | Inspect the active term and future Spring/Summer/Winter terms. Validate invalid date order in the form. Changing the live deadline affects other tests, so perform such mutations last and restore the value above. |
| **18–27, 128** — catalogue, offering CRUD/duplication/publication/CSV import | Administrator Course catalogue / Course offerings | Existing 77-course catalogue is retained. Inspect Winter offerings with occupied groups 31/39 and spare groups 32–34. Attempting to reduce capacity below actual occupancy, delete occupied slots or unpublish required offerings should be refused. A future Winter target is available for duplication; duplicated slots should be unoccupied and unpublished. Use a distinct temporary course code if manually testing create/import; do not overwrite curriculum courses. |
| **28–30** — templates/assignment | Coordinator Schedule templates; Mariam details | QA templates exist for each existing normal cohort with complete component assignments. Reassign Mariam from QA group 31 to 32 to check the whole timetable changes coherently. Do this after viewing her starting schedule. |
| **31–33, 49** — schedules, courses, print/PDF | Rana/Mariam/Ziad My schedule and Registered courses; Karim My schedule | Normal students have complete processed schedules. Karim has a final advising schedule and PDF. Fady/Hana can review a completed draft; an incomplete/reopened schedule such as Omar's is hidden until ready. PDF requires a processed schedule. |
| **34–39** — normal swaps | Rana → Swap schedule; Ziad → swap history; Mariam → new request | Rana has eligible groups with exactly matching subjects and an open request; a second open request should be refused. Ziad's withdrawal is retained. Mariam can submit then withdraw her own request. A successful two-person completion cannot be prepared with these existing cohorts; see constraints. |
| **40–48** — slot requests/decisions | Hana Slot-change requests; Tamer or Coordinator Slot-change requests; Fady history | View Hana's pending request. Staff see group 34 as an available parallel session and EDPT group 39 as full, with a real owner. A full/clashing choice must be disabled/refused. Approve an available exact slot, or reject with a note; only that component changes. Fady has an already approved request; Hana also has rejected/withdrawn examples. Another student must not access Hana's request. Processed Karim must not submit a new pre-processing request. |
| **55–56** — transcripts/PDF | Any advising student Transcript; assigned staff's student transcript link | Select an attended year from the reconciled history and inspect grades/credit totals; download the displayed transcript PDF. Mariam's earlier unsuccessful attempt remains in history, with a later successful retake. |
| **57–58** — preferences | Hana/Fady Preferences; Advisor student Preferences | Every advising student has a preference record; earlier preferences are retained. Save ranked day/time preferences and view them as staff. Contradictory preferred/avoided days must be refused. Preferences cannot override full seats, clashes or mandatory courses. |
| **60** — bachelor project | Salma's Advisor details/draft | Eligibility data is present. No completed project approval/payment was fabricated. See the catalogue/semester discrepancy and probation restriction below. |
| **62–63, 70–80** — building/reviewing drafts | Laila → Omar or Nour draft; Marawan → Salma draft | Inspect selected/mandatory/eligible courses, allowance and exact sessions. Save a draft note, try adding an eligible course within remaining hours, and try exceeding the limit. Mandatory removal must use its request flow. Omar/Nour can be validated and marked ready again. Mixed-case course editing can expose the reported defect. |
| **64–69** — mandatory removals | Coordinator Mandatory removals | Ahmed/MATH 501 is Pending; Nour/MATH 501 is Approved; Karim/CSEN 701 is Rejected. Search/filter by ID, course, Advisor, status and date. Nour's removed course is absent from the unprocessed draft; Karim's rejected course remains mandatory. Earlier requests are retained. |
| **81–82** — processing/reopening | Laila → Omar draft; Tamer → Hana draft; Karim's Advisor → final schedule | Reopened Omar requires Ready for Student Review again before processing. Hana cannot process while a slot request is Pending. Reopen Karim through the reason window; blank reason is refused. A processed schedule is read-only until reopened. |
| **83–88, 90–97** — extra-hour lifecycle/payment | Existing advising students | Models and legacy shortcuts exist, but the complete request/decision/settlement UI/API flow is absent. All current advising students are on probation and cannot validly receive extra hours. No fake successful payments or approval histories are inserted. |
| **89** — wallet | Karim Wallet; Hana Wallet | Karim retains EGP 2,200 and original refund/payment/deferred entries. Hana has zero balance. A debit above the available balance must fail. Avoid triggering new ledger transactions until finishing the initial-data checks. |
| **98–100** — financial list/search/filter | Coordinator or Administrator Financial records | The page and its empty/filter states can be tested. No valid new paid extra-hour record can be produced for the current probation-only advising cohort through the missing settlement flow. The existing wallet ledger is not relabelled as an approved extra-hour payment. |
| **101–102, 127** — financial detail/reversal/export | Financial records | These handlers/screens are absent in this version; data alone cannot implement them. |
| **103** — Advisor-built graduation plans | Each Advisor → Graduation plans → a student | **Create plan** makes a blank draft with the next Winter, Spring and Summer terms and every remaining course unassigned; the Advisor places each course. Check that terms are greyed out for wrong seasons, prerequisite order and the per-term (reduced) allowance, and that an unfinished draft saves. Coordinator acceptance is limited to plans whose courses fit in the next three upcoming terms. |
| **104–115** — graduation submission/review and exit-exam approval | Advisor Graduation plans; Coordinator Pending work; student details | Advisors can edit private Draft plans and submit only when all remaining courses are assigned to upcoming seasonal terms, except one failed course represented by an approved exit exam. A request requires exactly one remaining failed course that is the only course left without a term, plus an explanation. Coordinators approve or reject exit-exam requests with a response note. In the **Graduation plan requests** section of Pending work, Coordinators review submitted terms and accept or reject with a response note. Acceptance requires all planned courses to fit within the next three upcoming terms; rejection returns the plan to its creating Advisor as a private editable draft. From student details, the owning Advisor can open that student's draft or submitted plan, and the Coordinator can open submitted or accepted plans only. Submitted and accepted plans are read-only; a rejected draft can be corrected and resubmitted. |
| **116** — external calendar | A processed student's My schedule/calendar control | Existing calendar connections are preserved. No OAuth authorization, sync, provider event change or disconnect is performed. A real calendar test requires your deliberate action. |
| **118** — probation warning email | Staff student probation details | Academic history exists for probation checks. Email dispatch was not invoked, so this preparation cannot establish delivery success. |

## Constraints and application issues found

- **No extra students:** the three Normal students have different major/semester combinations (CS3, DMET5, DMET7). They cannot legally complete each other's swaps. Complete, anonymous two-person swap success requires an additional compatible existing account or a deliberate cohort change; neither was performed. The workbook evaluation minimum of ten advising students also exceeds the nine existing advising accounts.
- **Mixed-case course codes:** catalogue entries such as `PHYSp 301` are case sensitive, while draft-course setters and mandatory-removal creation uppercase codes. The prepared data retains canonical catalogue codes. Replacing/editing those course arrays or requesting removal can produce mismatches. Application source is not changed to hide this defect.
- **Mandatory candidates:** `mandatoryCourseCandidates` includes unattempted catalogue courses as well as failed/unattended courses; the UI displays these candidates. Draft validation filters failed/unattended statuses, but the candidate page is broader than requirement 61.
- **Removal after prior processing:** the removal decision handler pulls a course from an unprocessed draft but does not retire an existing current registration or reconcile its reservations. Nour's demonstration registration/reservations were reconciled in the preparation script. The application behavior itself is unchanged.
- **Bachelor project:** requirement 60 and its handler permit Winter or Spring, while the catalogue lists BACH 800 as Spring. The full associated extra-hours/payment flow is absent, and probation prevents valid extra-hour increases for this cohort. No approved project/payment is fabricated.
- **Graduation planning:** submitted plans stay read-only while awaiting a Coordinator decision; the Coordinator's graduation-plan acceptance/rejection workflow is not implemented. Exit-exam eligibility is based on the student's sole failed course being the only course the Advisor left without a term. Plans only offer the next Winter, Spring and Summer terms.
- **Legacy history:** older workflow events without captured versions/reasons are retained and explicitly labelled by the app. New processing/reopening entries contain the complete captured data; historical details are not invented.
- **Older unresolved references:** four old advising drafts, one scheduling-preference record and one calendar connection already reference deleted accounts/catalogue records/terms. These unrelated records are preserved; accounts are not recreated or reassigned to make them appear valid. All newly prepared records pass the reference audit. The calendar connection cannot be treated as a working connection for one of the current accounts.
- **Coordinator removal notifications:** the mandatory-removal creation handler saves the request but does not emit the Coordinator notification required by requirement 120. The Pending request is visible on its request page/dashboard; preparation does not manufacture a notification to hide the missing handler behavior.
- **Removing a draft course:** the course-removal handler saves the shorter course array without releasing the removed course's slot counters. Initial demonstration occupancy is reconciled, but subsequent manual removals can expose this existing defect.
- **Published offerings in graduation planning:** term choices are checked against catalogue seasons/prerequisites rather than published future offerings.
- **Enrollment:** Farah's inactive enrollment is retained; it is distinct from the account's activation flag. Reminder exclusion is implemented, while not every scheduling endpoint enforces enrollment status.

This feature update changes the graduation-plan UI, model, route handler, and validation tests. The unrelated constraints above are reported for the owning contributors to resolve separately; no fixture-data changes are made here.

## Repeatable execution and evidence

From the project root:

For this dataset, use these commands. `npm run seed` is the project's separate reset routine.

```powershell
# Read-only preview
node server/scripts/populateManualTestingData.js

# Populate/resume; keep the same private journal directory
node server/scripts/populateManualTestingData.js --apply --output-dir D:\ACL-TEAM-manual-testing\private

# Read-only verification after population
node server/scripts/populateManualTestingData.js --verify --output-dir D:\ACL-TEAM-manual-testing\private

# Isolated tests of complete session scheduling and impossible timetable rejection
npm --prefix server test -- --runInBand tests/populateManualTestingData.test.js
```

Finished phases are skipped on rerun, preserving subsequent manual testing actions. Running without the existing journal is a new preparation run, not a reset. Run only one population process at a time. The private backup/journal contains sensitive existing authentication records and must stay outside Git; never share it or paste its contents.

Machine-readable integrity results are saved privately as `D:\ACL-TEAM-manual-testing\private\verification.json`. Browser screenshots and `browser-verification.json` are saved under `D:\ACL-TEAM-manual-testing`. Browser checks use real frontend pages and real Express handlers against this database through an in-process API bridge, with synthetic authenticated sessions; they do not exercise password login or start the backend reminder scheduler. Browser checks do not dismiss your unread reminders.

## Recorded results

The backup contains all **23 original collections / 1,056 documents**. Comparing the final database with that backup found **269 new documents, 599 updated documents and zero removed documents**. Some new notifications are produced automatically by the existing application's reminder worker. Original grades/results, registration IDs, account identities/passwords/roles, advisor assignments, activation, wallet ledger/balances, catalogue and calendar records are preserved. GPA is recalculated from the reconciled histories, including Mariam's added successful retake.

| Collection / feature | Before → after | Change |
| --- | --- | --- |
| Accounts / students | 19 → 19 / 12 → 12 | No new accounts or students |
| Catalogue courses | 77 → 77 | Unchanged |
| Academic terms | 10 → 17 | Seven historical/future terms; active deadline updated |
| Course offerings | 249 → 366 | Historical references plus complete current-session options; original slots retained |
| Course registrations | 519 → 532 | Original records retained and reconciled; 13 additional records |
| Advising drafts | 10 → 13 | Nine current advising students have drafts; four older unrelated orphan drafts retained |
| Standard templates | 10 → 19 | Nine complete QA templates added |
| Normal swap requests | 0 → 2 | One Open and one Withdrawn |
| Slot-change requests | 2 → 6 | Four new requests covering Pending, Approved, Rejected and Withdrawn |
| Mandatory removals | 3 → 6 | Three new requests covering Pending, Approved and Rejected |
| Preferences | 2 → 10 | Each current advising student has preferences; one older orphan retained |
| Graduation plans | 4 → 9 | Generated/refreshed for all nine assigned advising students |
| Notifications | 108 → 167 | Actual workflow events and unread deadline reminders |
| Workflow actions | 32 → 71 | Real completed domain actions; history displays 32 processing/reopening entries |
| Wallet transactions | 3 → 3 | Original ledger and balances unchanged |
| Extra-hours requests / financial records / exit-exam decisions | 0 → 0 | No invalid probation approvals, fake charges or unsupported exam approvals |

Verification completed:

- **143 integrity/API checks passed:** account preservation, original grades/history, GPA, seasons, exact draft validation, new references, privacy/role restrictions, reminder scope, history/date/search/export and workflow visibility.
- Repeating `--apply` skipped every finished phase and left database counts unchanged.
- **26 browser checks passed:** all 19 account profiles; Coordinator popup/dashboard; action/search filtering and actual CSV download; Hana's slot requests; Rana's swap page; Karim's final schedule and wallet. History screenshots inspected at **1440px and 375px**. No runtime or API response errors were observed by the browser checks.
- Processed Karim's schedule PDF and Omar's 2024/2025 transcript PDF returned valid PDF data. Review-ready Hana's processed-schedule PDF request was correctly refused.
- Two isolated timetable-preparation tests passed, including refusing a timetable that cannot fit the available periods.
- Client production build passed with the existing large-bundle warning. Existing application/UI files, routes, links, schemas, dependencies and environment files have no changes.

Full non-secret count/download results: `D:\ACL-TEAM-manual-testing\population-summary.json`. The reusable script, its tests and this guide are the only repository additions, on branch `feature/manual-testing-data`.
