
## One look for everyone
- All styling lives in `src/ui/theme.css`. All shared components live in `src/ui/index.jsx`.
- Build pages only from those: `PageHeader`, `Card`, `Button`, `Field`, `Table`, `Alert`, `Badge`, `EmptyState`, `DetailCard`, `ShortcutGrid`.
- Do not write your own hex colors, fonts, inline `style={{}}` or new CSS files. Colors, font sizes/weights, spacing and radius are CSS variables in `:root` of `theme.css` (`--color-*`, `--text-*`, `--weight-*`, `--space-*`, `--radius*`).
- Common layout needs have classes in `theme.css` (see "Shared layout helpers"): `details-list` for label/value lists, `card-grid`, `section-title`, `stat-value`, `toolbar` modifiers (`is-flush`, `align-start`, `align-center`), `text-muted`, `input-md`, spacing helpers (`mt-3`, `mb-0`, ...). If something is missing, add it there instead of inline.
- Every page renders inside `DashboardLayout` (sidebar, header with notifications, content), which each role's `routes.jsx` already applies.

## Where things go
src/auth/                    Login, ResetPassword (before login)
src/roles/normalStudent/     Normal Student only
src/roles/advisingStudent/   Advising Student only
src/roles/advisor/           Advisor only
src/roles/coordinator/       Coordinator only
src/roles/administrator/     Administrator only
src/roles/shared/pages/      Pages used by more than one role (profile, schedule, student list...)
src/feedback/                Toasts (`useToast`, `withToast`)
src/notifications/           Notification polling, header bell (the only place notifications are shown)

Each role folder has `nav.js` (sidebar links), `routes.jsx` (URLs) and `pages/`. `pages/Home.jsx` is the role's homepage.
A shared page must work for every role listed in its comment (check `req.user.role` for what to show).

## API calls
Always use the one Axios instance in `src/api.js` (base URL from `VITE_API_BASE_URL`, auth header and 401 handling built in).
Use `getErrorMessage(err, 'Readable fallback')` to show backend errors.

## Feedback
Every create / save / update / delete shows a toast. Wrap the call with `withToast` (or call `toast.success` / `toast.error` yourself):
```jsx
const toast = useToast();
await withToast(toast, () => api.put(`/terms/${id}`, body), {
  success: (res) => `Academic term '${res.data.name}' updated`,
  error: 'Could not save the academic term',
});
```
GET requests never show toasts. Keep field validation errors inline next to the field.

## Page pattern
```jsx
import { PageHeader, Card, Table, Alert } from '../../../ui';
import api from '../../../api';
```
Show a loading state (`<Alert>Loading …</Alert>`), show errors with `<Alert kind="error">`, and show empty lists with `Table`'s empty message.
