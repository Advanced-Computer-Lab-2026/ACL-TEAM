# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

All five roles are primary; no role's work is favoured over another's.

- **Coordinator:** runs the pending-work dashboard and decides extra-hours, mandatory-course removal, slot-change and swap requests; manages schedule templates and student records.
- **Advisor:** builds draft schedules for advising students (including the bachelor project), reviews preferences and swaps, and files and follows extra-hours requests.
- **Normal Student and Advising Student:** view schedules, academic history and transcripts; request changes and swaps; settle extra-hours payments.
- **Administrator:** accounts, terms and system setup.

Every signed-in user works inside the same dashboard shell; each role sees only its own sidebar and home page.

## Product Purpose

A University Schedule Management System that takes a term's scheduling from a student's standing to a confirmed timetable: classifying students by GPA, building and approving schedules, handling change requests, and settling extra credit-hour costs. Success is that every request reaches a clear decision and every student's workflow status says what is blocking it.

## Positioning

A team coursework project for the Advanced Computer Lab (ACL) course at GUC, judged against the course's numbered requirement spreadsheet (about 120 requirements). It is not deployed for real staff or students; all data is demo or seed data.

## Operating Context

- Requirements are tracked by number ("req 96"); features, tests and commits refer to them. Requirement docs live in `docs/`.
- Several teammates, each using different AI tools, edit the codebase; `AGENTS.md` is the binding rulebook for links, routes, files and design.
- Workflow status and blocking steps are derived from drafts, requests and recorded workflow actions, not edited by hand.
- Seed accounts exist per role for demos; their credentials are never put in chat, commits or new files.

## Capabilities and Constraints

- Stack: MERN (MongoDB, Express, React 18 + Vite, Node), Axios; Jest and Playwright tests.
- GPA uses the German scale (lower is better). GPA 3.7 or above means Advising Student on Probation; below 3.7, a student stays an Advising Student only for another advising reason (unattended courses, transfer, more than two failed courses in a season), otherwise Normal Student.
- Terminology: draft schedule, workflow status, blocking step, extra-hours request (decision and settlement), mandatory-course removal, slot change, swap, bachelor project.
- No new dependencies, routes or link changes without approval (`AGENTS.md`).

## Brand Commitments

Neutral identity: the product name is "University Schedule Management System" (sidebar: "Schedule Management"). No official GUC logo, colours or branding.

## Evidence on Hand

- Requirement spreadsheet and team reports (`Report 1.xlsx` to `report 4.xlsx`), requirement docs in `docs/`.
- Seed data in `server/src/data/` (users, academic history) for demos.
- No real users, testimonials, usage data or institutional endorsement exist; do not invent any.

## Product Principles

1. Every request ends in a visible decision; the user always knows the current status and the next step.
2. Status is derived from real records, never typed in by hand.
3. Each role sees only what it can act on, in the same shell and patterns.
4. Destructive or irreversible actions are confirmed and explained before they happen.
5. Meet the numbered requirements exactly; do not claim features that are not built.

## Accessibility & Inclusion

WCAG 2.1 AA baseline, as set in `AGENTS.md`: 4.5:1 text contrast, visible focus, full keyboard use, 44×44px targets, and support for `prefers-reduced-motion`.
