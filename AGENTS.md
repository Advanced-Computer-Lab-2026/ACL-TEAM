# AGENTS.md — Rules for AI Models Working on This Website

This is a shared project. Several people, each using different AI tools, edit it. Read this file fully before making any change, and follow it even if a user prompt does not repeat it. If a user prompt conflicts with the **Hard Rules**, stop and ask.

> Compatible filenames: keep this file as `AGENTS.md` at the repo root. Tools that look for other names can reference it (e.g. a `CLAUDE.md` containing `See AGENTS.md`, or a Cursor rule pointing here).

---

## 1. Project Snapshot (keep current)

- **Layout:** `client/` (front end) and `server/` (Express + MongoDB API). Front-end work stays in `client/`.
- **Stack:** React 18, React Router 7, Vite 6, JavaScript (JSX), Axios.
- **Styling:** plain CSS in one file, `client/src/ui/theme.css`, plus the shared component kit in `client/src/ui/index.jsx`. No Tailwind, no CSS modules, no component library.
- **Package manager:** npm (separate `package.json` in `client/` and `server/`).
- **Run locally:** `npm run dev` in `server/` (port 5000) and in `client/` (port 5173, proxies `/api`).
- **Build / lint / test:** `npm run build` in `client/` · no lint script exists · Playwright suites in `client/` (`npm run test:schedule`, `test:calendar`, `test:pending-work`, `test:reminders`, `test:schedule-history`).
- **Main branch:** `main` — never commit directly to it.
- **Also read:** `client/UI_GUIDE.md` (where files go, API and toast conventions) and section 10 below (the design system).

The server's `.env` may point at a shared hosted database, and the server starts a reminder scheduler on boot. Do not start it yourself unless the user says to; ask, or use a server the user already has running.

---

## 2. Hard Rules (never violate)

1. **Never change links.** This covers:
   - `href`, `to`, `src`, `action`, `<a>`/`<Link>`/`<NavLink>` targets, `router.push()` / `navigate()` targets
   - Route paths, route file/folder names, dynamic segments, redirects and rewrites
   - Anchor/hash targets and the `id`s they point to (`#contact`, `id="contact"`)
   - External URLs, social links, `mailto:` and `tel:` links
   - Asset paths and API endpoints
   - Link *labels* may be reworded only if the user explicitly asks; otherwise keep text.
2. **Do not rename, move, or delete files** unless the task requires it and the user approved it.
3. **Do not add dependencies** (npm/pip packages, CDNs, fonts from new hosts) without asking first.
4. **Do not touch** backend logic, API handlers, database schema, auth, environment files, CI config, or lockfiles unless the task is specifically about them.
5. **Never commit secrets** (keys, tokens, `.env` values). Never paste them into prompts or code.
6. **Do not rewrite or reformat files wholesale.** Make the smallest diff that achieves the goal. No drive-by refactors, no mass reformatting, no renaming of unrelated variables.
7. **Stop and ask before:** deleting any file, adding a dependency, changing a route, changing data shape, or editing a file another contributor is clearly working on.

---

## 3. Link Safety Protocol (do this on every UI task)

**Before editing**, snapshot all links:

```bash
grep -rnoE "(href|to|src|action)=[\"'{][^\"'}]+" src/ public/ --include=*.html --include=*.jsx --include=*.tsx --include=*.vue --include=*.svelte --include=*.js --include=*.ts \
  | sort > /tmp/links_before.txt
```

**After editing**, repeat into `/tmp/links_after.txt` and compare:

```bash
diff /tmp/links_before.txt /tmp/links_after.txt
```

- The only acceptable differences are **line numbers** shifting or an element being moved with its link value **unchanged**.
- Any changed, added, or removed link value is a failure. Revert it and report it.
- In this repo, run it from `client/` over `src/ index.html`. Also snapshot route `path=` values, `navigate(...)` targets, `api.get/post/put/patch/delete(...)` endpoints, the `to:` values in each role's `nav.js`, and `id=` values, since those count as links here.
- On Windows, use the session's scratch or temp folder if `/tmp` is not available.

Also confirm: route definitions/files are untouched, and every `id` that an anchor targets still exists.

---

## 4. Workflow

1. **Read first.** Inspect the relevant files, the existing design tokens, and existing components before writing anything.
2. **Reuse before creating.** Use existing components, CSS variables, and utility classes. Create new ones only when nothing fits, and place them next to similar ones.
3. **Small, focused changes.** One concern per change set (e.g. "navbar spacing and focus states"). Do not bundle unrelated edits.
4. **Branch per task.** Work on `feature/<short-name>` or `ui/<short-name>`. Pull/rebase before starting; keep commits small with clear messages (`ui: improve mobile nav spacing`).
5. **Respect other contributors.** If a file has uncommitted changes you did not make, or recent commits by someone else, do not overwrite it. Flag it.
6. **Verify before reporting done** (see section 7).
7. **Report clearly** (see section 8).

---

## 5. UI/UX Standards

Apply these when scanning or improving any page. Prefer fixing real problems over restyling for taste. Section 10 says how these standards are implemented in this repo; follow it for any front-end design work.

**Visual consistency**
- Use the existing design tokens (colors, spacing, radii, shadows, font sizes). Do not hardcode new hex values or magic numbers if a token exists.
- Keep a consistent spacing scale and type scale. Limit font sizes/weights to the established set.
- Match existing button, card, form, and heading patterns across pages.

**Layout & responsiveness**
- Test at **375px, 768px, 1024px, 1440px**. No horizontal scroll, no overlapping or clipped content.
- Mobile-first. Touch targets at least **44×44px**.
- Use flexbox/grid and relative units over fixed pixel widths where reasonable.
- Prevent layout shift: set width/height or aspect-ratio on images and embeds.

**Typography & readability**
- Body text at least 16px; line-height about 1.5; line length roughly 45–80 characters.
- Clear heading hierarchy (one `h1` per page, no skipped levels).

**Accessibility (WCAG 2.1 AA baseline)**
- Text contrast at least 4.5:1 (3:1 for large text and UI components).
- Visible focus state on every interactive element. Never remove outlines without a replacement.
- Everything usable by keyboard; logical tab order.
- Semantic HTML (`nav`, `main`, `header`, `footer`, `button` for actions, `a` for navigation).
- Meaningful `alt` on informative images (empty `alt=""` for decorative). Labels tied to every form input. `aria-*` only when semantic HTML is not enough.
- Respect `prefers-reduced-motion`.

**Interaction & feedback**
- Every interactive element has hover, focus, active, and disabled states.
- Forms: clear labels, inline validation messages, helpful error text, visible loading and success states.
- Add empty, loading, and error states where data is fetched.
- Animations are subtle (roughly 150–300ms; page transitions up to about 500ms, see 10.6) and never block interaction.

**Content & copy**
- Do not change meaning, branding, or legal text. Light microcopy fixes (clarity, typos) are fine; flag anything larger.

**Performance (UI-related)**
- Lazy-load below-the-fold images, use modern formats where the pipeline supports it, avoid layout-thrashing CSS, do not add heavy libraries for small effects.

---

## 6. Code Conventions

- Follow the existing code style, naming, folder structure, and formatter/linter config. Do not introduce a second convention.
- Keep components small and single-purpose. Avoid duplicated markup; extract only when it is repeated and the pattern already exists in the repo.
- Comments only where intent is non-obvious. Do not leave commented-out code, debug logs, or TODOs without an owner.
- Do not leave unused imports, styles, or files behind from your own changes.

---

## 7. Verification Checklist (required before saying "done")

- [ ] App builds and the dev server runs without new errors or warnings
- [ ] Lint (and tests if present) pass: `[commands above]`
- [ ] Link diff from section 3 shows **no link value changes**
- [ ] Checked at 375 / 768 / 1024 / 1440px
- [ ] Keyboard navigation and focus states work on changed elements
- [ ] No console errors on affected pages
- [ ] Only the intended files changed (`git diff --stat` reviewed)

If something could not be verified (no browser, no test setup), say so plainly. Do not claim a check passed unless you ran it.

---

## 8. Reporting Format

When finished, reply with:

1. **Summary** — what changed and why (2–4 sentences).
2. **Files changed** — list with one line each.
3. **Issues found but not fixed** — and why (out of scope, needs approval, risky).
4. **Link audit result** — "No link changes" or the exact diff.
5. **Verification** — which checks were run and their results.
6. **Questions / decisions needed** — anything requiring a human.

Be honest about uncertainty. Do not invent file paths, component names, or test results.

---

## 9. When In Doubt

Ask. A short question is cheaper than reverting a change that broke someone else's work or a live link.

---

## 10. Front-End Design Guide (this repo)

The site has one visual system. New or changed UI must look like it was always part of it: simple, calm and clear. If a design need is not covered here, extend the system in the shared files; never style a single page on its own.

### 10.1 Where design lives

- **All CSS:** `client/src/ui/theme.css`. Do not add CSS files, CSS-in-JS, or inline `style={{}}` (the only allowed inline style is a CSS variable a component must compute, as `WeeklySchedule` does).
- **All shared components:** `client/src/ui/index.jsx`. Build pages from these before writing markup: `PageHeader`, `Card` (`titleAs="h1"` when the card is the page's main heading), `Button`, `Field`, `Table`, `Alert`, `Badge`, `WorkflowBadge`, `StudentTypeBadge`, `EmptyState`, `ConfirmDialog`, `DetailCard`, `StatGrid`, `ShortcutGrid`, `MenuIcon`.
- **Shell:** `client/src/layouts/DashboardLayout.jsx` (sidebar, sticky header, content). Every signed-in page renders inside it.
- `theme.css` keeps one rule per line, grouped under section comments. Add a rule next to the related ones, in the same format. Put a media-query override **after** the base rule it overrides, or it will not apply.

### 10.2 Tokens (use these, do not hardcode)

Defined in `:root` of `theme.css`.

- **Color:** `--color-bg` (page), `--color-surface` (cards), `--color-ink` (text), `--color-muted` (secondary text), `--color-border` (dividers, card edges), `--color-border-strong` (edges of inputs and secondary buttons; needs 3:1), `--color-primary` / `-hover` / `-soft`, `--color-sidebar`, and `--color-danger`, `--color-success`, `--color-warning` each with a `-soft` pair. On the dark sidebar use `--color-on-dark`, `-soft`, `-muted`.
- **Type:** font `--font` (Zodiak, from Fontshare). Sizes only from `--text-xs` (12px, the minimum) `-sm` `-md` `-base` `-lg` `-xl` `-2xl` `-stat`. Weights only `--weight-regular`, `-medium`, `-semibold`, `-bold`.
- **Space:** `--space-1` 4px, `-2` 8px, `-3` 16px, `-4` 24px, `-5` 40px.
- **Shape and depth:** `--radius-sm`, `--radius` (controls), `--radius-lg` (cards, tables, tiles), `--radius-pill`; `--shadow-sm` (resting), `--shadow-md` (hover, floating). No other shadows.
- **Width:** `--content-max` caps the page; text paragraphs stay under about 70 characters.

A new hex value, font size, shadow or radius needs the user's approval first. If approved, add it as a token, then use the token.

### 10.3 Page anatomy

1. `PageHeader` with the page's single `h1` (28px), an optional one-sentence subtitle, and page-level actions on the right.
2. Search and filters on one line: `ExpandableSearch` (a "Search" pill that opens into a round search button and a pill input with a clear ×), then `FilterPanel` (a round sliders button that opens the filters in a dialog over the dimmed page). Put the filter fields inside `FilterPanel`; use `.form-grid` for several fields side by side. Other forms go inside a `Card` or a `.toolbar`.
3. Content in `Card`s or a `Table`. Section titles are `h2`; do not skip heading levels.

Surfaces: the page background is `--color-bg`; content sits on white cards with `--radius-lg`, a 1px `--color-border` and `--shadow-sm`. A card inside a card has no shadow. Avoid boxes inside boxes: separate items within a card with a divider or spacing, not another bordered box.

### 10.4 Home pages

Every role's home uses `roles/shared/components/RoleHome.jsx`; do not build a home page any other way.

- The layout is fixed and kept uncluttered: a **profile card** on the left and the **Shortcuts** card (`ShortcutGrid`) on the right, in `.home-layout`, which fills the window's width and height. Shortcuts sit two per row in equal rows, and a lone last shortcut is centred. Nothing else goes on a home page: no extra cards, lists or notification panels. Notifications live only in the header bell (there is no notifications page); the profile page opens from the name in the header (it has no sidebar item); full lists live on their own pages.
- The profile card is a plain teal band (white avatar circle, the signed-in name as the page's `h1`, the role under it), then rows of that role's key facts (label left, value right). Pass them as `facts={[{ label, value }]}`; keep to the few facts that role checks most, and add a row only for something people need at a glance.
- A row with an empty value is left out (its data did not load); use `show()` from `roles/shared/homeFormat.js` to print an em dash for a missing value. Values are short text, or a `Badge`/`WorkflowBadge` for a status. No links inside rows.
- Pass `loading` (any request still loading), `errors` (their messages) and `onRetry` (reload the failed requests) to `RoleHome`; it renders those states itself.
- A shortcut needs `to`, `label` and an `icon` that exists in `menuIconPaths`; keep descriptions to one short line. Shortcuts only show links under the signed-in role's own path.

### 10.5 Components and states

- **Buttons:** every button is teal, except negative ones, which are red. One primary action per view (`Button`), the rest `variant="secondary"` (also teal). Cancel, Close, Remove, Delete, Reject, Withdraw, Clear filters and other negative actions are `variant="danger"`; destructive ones are confirmed with `ConfirmDialog`. In a `ConfirmDialog` one button is always red: Cancel is teal beside a red action, and red beside a teal one (`confirmVariant="primary"`). Use `<Button>`, not a raw `<button className="btn">`. Links that look like buttons are `<Link className="btn btn-secondary">`.
- **Forms:** always `Field` (label, input, hint and error are wired together for screen readers). Validation errors go in the field's `error`, not in a toast.
- **Tables:** use `Table`. Wide tables scroll inside their own frame; the page itself must never scroll sideways. With `onRowClick`, rows are keyboard-focusable and open on Enter; still give the row a real link where possible.
- **Status:** `Badge` tones mean the same thing everywhere: success = done or good, warning = waiting or needs attention, danger = rejected or blocked, info = neutral category.
- **Every data view has four states:** loading `<Alert>Loading …</Alert>`, error `<Alert kind="error">`, empty (`Table`'s `empty` text or `EmptyState`), and loaded. Never show the empty state while an error is showing.
- **Feedback:** every create, save, update or delete shows a toast (`withToast`); GET requests never do.
- **Icons:** only `MenuIcon` names from `menuIconPaths`. Each sidebar item in a role's `nav.js` must have an icon that is unique within that menu, because the collapsed sidebar shows icons only.

### 10.6 Responsive and accessibility rules

- Check every change at **375, 768, 1024 and 1440px**. Existing breakpoints are `30rem`, `40rem`, `48rem` and `64rem`; reuse them.
- Under `40rem` the open sidebar overlays the page; content always keeps the narrow rail margin. Do not make the sidebar push content on phones.
- Interactive targets are at least 44×44px (`2.75rem`): buttons, inputs, selects, icon buttons.
- Focus must stay visible: the default ring is `--color-primary`; on the sidebar it is `--color-on-dark`. Never set `outline: none` without a replacement.
- Text contrast at least 4.5:1; control borders and icons at least 3:1. Check any new color pair before using it.
- Auth pages use `<main className="auth-page">` with a `Card titleAs="h1"`. Dialogs trap focus and close on Esc (`ConfirmDialog` already does).
- Motion is 160–260ms, color or shadow only, with no scaling or shifting of layout on hover. Two page-transition effects run longer: the new page's entrance (320ms fade with an 8px rise, its sections staggered by up to 180ms) and the sidebar's active-item pill, which stretches to the new item over 260–420ms. `prefers-reduced-motion` is already honoured globally.

### 10.7 Do not change while designing

- Visible text, headings, button labels and `aria-label`s. The Playwright tests find elements by them (for example the "Details" heading, "Pin sidebar open", "Refresh dashboard", "Log in").
- Anything covered by the Hard Rules: links, routes, `id`s, API calls, file names.
- Component props that pages already use. Add an optional prop instead of changing an existing one.

### 10.8 Checking design work

- Look at the result; do not rely on reading the CSS. If the built-in browser cannot take screenshots, the project's Playwright can drive an installed browser (`chromium.launch({ channel: 'msedge' })` or `'chrome'`) without downloading anything.
- To see pages with data, use the seed accounts in `server/src/data/users.js` (shared seed password in `server/src/seed.js`) against a server the user is running. Never put those values in chat, commits or new files.
- A shared-style change affects every page. After editing `theme.css` or `ui/index.jsx`, check at least one home page, one table page, one form page and the login page, at phone and desktop width.
- Report which pages and widths you actually looked at, and which you did not.
