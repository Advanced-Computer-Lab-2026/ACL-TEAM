
## One look for everyone
- All styling lives in `src/ui/theme.css`. All shared components live in `src/ui/index.jsx`.
- Build pages only from those: `PageHeader`, `Card`, `Button`, `Field`, `Table`, `Alert`, `Badge`, `EmptyState`.
- Do not write your own hex colors, fonts, or new CSS files. If something is missing from the kit, ask the UI owner to add it to `theme.css` / `ui/index.jsx` (one person edits these two files, to avoid merge conflicts).
- Every page renders inside `DashboardLayout`, which each role's `routes.jsx` already applies.

## Where things go
src/auth/                    Login, ResetPassword (before login)
src/roles/normalStudent/     Normal Student only
src/roles/advisingStudent/   Advising Student only
src/roles/advisor/           Advisor only
src/roles/coordinator/       Coordinator only
src/roles/administrator/     Administrator only
src/roles/shared/pages/      Pages used by more than one role (profile, notifications, schedule, student list...)

Each role folder has `nav.js` (sidebar links), `routes.jsx` (URLs) and `pages/`.
Every page already exists as a placeholder with its requirement numbers in a comment. Open your file and build inside it.
A shared page must work for every role listed in its comment (check `req.user.role` for what to show).

## Page pattern
```jsx
import { PageHeader, Card, Table, Alert } from '../../../ui';
import api from '../../../api';
```
Show a loading state, show errors with `<Alert kind="error">`, and show empty lists with `Table`'s empty message.
