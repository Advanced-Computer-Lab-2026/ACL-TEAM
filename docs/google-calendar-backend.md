# Google Calendar backend — requirement 116

Normal Students and Advising Students can authorize Google Calendar and send their
processed, assigned schedule to a dedicated **GUC University Schedule** calendar.
Synchronization is on demand through the API. Both student schedule pages now
include Connect, Sync, Reconnect, and Disconnect controls, with connection status
and the last sync time. There is no background scheduler or Google-to-platform
schedule editing.

## Local setup

1. In a Google Cloud project, enable the **Google Calendar API**.
2. Configure the Google Auth Platform consent screen. For a project in testing,
   add the Google accounts that will test the feature as test users.
3. Create an OAuth client with the **Web application** type. Register this exact
   authorized redirect URI for the default local setup:
   `http://localhost:5000/api/calendar/google/callback`.
4. Add the following to your local `server/.env`:

   ```dotenv
   GOOGLE_CALENDAR_CLIENT_ID=<Google OAuth client ID>
   GOOGLE_CALENDAR_CLIENT_SECRET=<Google OAuth client secret>
   GOOGLE_CALENDAR_REDIRECT_URI=http://localhost:5000/api/calendar/google/callback
   GOOGLE_CALENDAR_TOKEN_ENCRYPTION_KEY=<64 hexadecimal characters>
   CLIENT_URL=http://localhost:5173
   ```

5. Generate the encryption key once with:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

   Keep this key stable and separate from `JWT_SECRET`. Replacing it makes existing
   stored credentials unreadable. Never commit the real `.env`.
6. From `server`, run `npm install` and restart the server with `npm run dev`.
   MongoDB must be available. The lock model waits for its unique index before
   acquiring a lease; automatic index creation must be enabled, or equivalent
   indexes must be provisioned by the deployment.

Use `localhost` consistently for frontend and backend rather than mixing it with
`127.0.0.1`. The frontend must send `credentials: 'include'` when requesting the
consent URL. The existing Vite `/api` proxy also supports the local flow. CORS
permits the origin configured in `CLIENT_URL` with credentials. Use HTTPS and
same-site frontend/API hosts (or a same-origin reverse proxy) in deployment so
the browser-binding cookie can be used throughout the OAuth flow.

No calendar password is requested or stored. The requested scopes are `openid`,
`email`, and `https://www.googleapis.com/auth/calendar.app.created`. The calendar
scope permits working with calendars created by this app; it avoids requesting
access to all of a student's personal calendars.

## API contract

All paths below start with `/api/calendar/google`. Except for `/callback`, every
endpoint requires `Authorization: Bearer <university-login-token>` and either the
Normal Student or Advising Student role. Student and calendar IDs from request
bodies are not used to choose the account or target calendar.

| Method | Path | Behavior |
| --- | --- | --- |
| POST | `/connect` | Creates a ten-minute OAuth attempt, sets an HttpOnly browser cookie, and returns `{ authorizationUrl }`. Open that URL in the same browser. |
| GET | `/callback` | Validates state, cookie, expiry, single use, and the current university session; exchanges the code; identifies the Google account; encrypts and saves tokens. |
| GET | `/status` | Returns configuration state and whitelisted connection metadata. Never returns encrypted or plaintext tokens. |
| POST | `/sync` | Sends the currently processed schedule to Google. No request body is needed. |
| DELETE | `/connection` | Revokes Google's grant, deletes local credentials, and invalidates pending OAuth attempts. Preserves the existing Google calendar and events. |

Browser callbacks with `Accept: text/html` return a `303` redirect to
`/normal-student/schedule?calendar=connected` or
`/advising-student/schedule?calendar=connected` at `CLIENT_URL`. Failures after the
student has been identified use `?calendar=error`. Invalid or expired attempts may
return a JSON error directly. API clients can request JSON using
`Accept: application/json`; success contains `authorizationVerified: true` and
`connected: true`. Codes, tokens, and raw Google errors never appear in redirects.

Example status:

```json
{
  "provider": "google",
  "configured": true,
  "connected": true,
  "scheduleReady": true,
  "requiresReconnect": false,
  "email": "student@gmail.com",
  "timeZone": "Africa/Cairo",
  "calendarId": "<app-created calendar ID>",
  "connectedAt": "2026-11-10T10:00:00.000Z",
  "lastSyncedAt": "2026-11-10T10:01:00.000Z",
  "lastSyncedTerm": "<term ID>",
  "syncedEventCount": 12
}
```

`connected` means a local connection record exists. If `requiresReconnect` is
true, the student must authorize again before syncing. Status does not contact
Google or proactively verify revocation. `scheduleReady` uses the same processed
status check as synchronization, including the current advising draft, so the
client can accurately enable its Sync button. The client also checks that its
schedule response has an active term.

Example synchronization response:

```json
{
  "calendarId": "<app-created calendar ID>",
  "timeZone": "Africa/Cairo",
  "term": { "id": "<term ID>", "name": "Winter", "academicYear": "2026/2027" },
  "eventCount": 12,
  "created": 2,
  "updated": 10,
  "removed": 1,
  "lastSyncedAt": "2026-11-10T10:01:00.000Z"
}
```

Counts refer to weekly event series, not individual class occurrences. `updated`
counts existing series written during reconciliation, including unchanged series.

## Synchronization behavior

- Uses the active term selection already used by the weekly schedule endpoints.
- Requires an explicit processed schedule. For advising students, an existing
  draft's status takes precedence over a stale status on the User record.
- Reads current-term, registered courses with no academic result, then exports
  only the student's assigned offering slots. Draft choices are never exported.
- Validates every assigned session before making Google mutations. Missing
  course/slot references and invalid times return an actionable conflict error.
- Creates a secondary calendar in `Africa/Cairo` on first sync. If the student
  deletes that calendar in Google, a later sync recreates it.
- Builds one weekly recurring series per assigned slot, starting on the first
  matching weekday on or after `teachingStart`, through the inclusive date of
  `teachingEnd`. UTC date labels stored by the term forms are interpreted as
  teaching dates; actual session times use the university timezone.
- Events include course code and name, Lecture/Tutorial/Lab, local time, room,
  and the offering's instructors when available. Luxon resolves timezone offsets;
  the IANA timezone on each series keeps local class times across DST changes.
- Stable event IDs and private ownership markers allow repeated syncs to update
  existing series. Lists are paginated. A retry recovers an insert whose response
  was lost; manually cancelled series can be recreated using replacement IDs.
- Removes obsolete or duplicate platform series for this student and this term
  only, after all desired series have been written. Personal events and events
  from other terms are preserved. An empty processed registration list clears the
  platform's series for the current term.
- Saves successful-sync metadata only after reconciliation completes. Google
  operations are not transactional: a failure can leave some changes applied.
  Running sync again reconciles them. A lost calendar-creation response or failed
  database save immediately after calendar creation can leave an unused calendar;
  event ID recovery cannot recover a lost calendar ID.

Synchronizing again is necessary after the platform schedule changes. There is
no automatic hook on course registration changes in this implementation.

## Credentials, reconnection, and concurrency

Access and refresh tokens are encrypted together using AES-256-GCM, a fresh nonce
per encryption, and authenticated context containing the student's ID. Credentials
are excluded from default model selection and JSON/object serialization. API
responses additionally whitelist fields.

Access tokens expiring within one minute are refreshed before use. The current
refresh token is retained if Google's refresh response omits a replacement; a
rotated refresh token is encrypted and saved. A Google API `401` causes one forced
refresh and one retry. `invalid_grant`, repeated `401`, unreadable credentials, or
loss of calendar scope marks the record as requiring reconnection. Transient
provider failures leave the connection available for retry.

Reauthorizing the same Google account retains its calendar and sync metadata.
Switching to a different Google account resets that metadata, so its calendar ID
cannot be used with another account's token. A new authorization must supply a
refresh token; an old account's refresh token is never combined with a new grant.

Disconnect normally revokes Google access before deleting local credentials.
If Google cannot be reached, local credentials are retained and the endpoint
returns an error so revocation can be retried. If stored ciphertext is corrupt,
the local record can still be deleted, but the response reports `revoked: false`
and asks the student to remove the app in Google account settings. The Google
calendar and events remain after disconnect. A fresh connection following a
disconnect starts with a new calendar reference and may create a new calendar.

Sync, callback persistence, and disconnect share a per-student MongoDB lease.
Concurrent operations return `409`. The lease is renewed before external API calls
and persistence; an expired or lost lease aborts further work. TTL cleanup recovers
locks after a process crashes. Pending OAuth attempts are deleted on disconnect.
The callback initially reads only the attempt's owner, then acquires the lease
before atomically consuming that attempt and exchanging the code. This prevents
a callback that started earlier from reconnecting after disconnect wins the lease.

## Failures and verification

| Status | Meaning |
| --- | --- |
| 400 | Invalid callback, denied consent, missing code, or missing offline access. |
| 401 | Missing/invalid university login, or a changed university session at callback. |
| 403 | Disallowed university role or missing Google permission/account information. |
| 409 | No connection/current term/processed schedule, invalid assignments, reconnect needed, or concurrent operation. |
| 502 | Google network/API failure or malformed provider response. |
| 503 | Missing/invalid configuration or Google API rate limiting. |
| 500 | Unexpected storage/server failure; internal details are not returned. |

From `server`:

```powershell
npm test -- --runInBand calendar
npm test -- --runInBand
```

Tests use mocked Google responses and MongoDB model operations. Lifecycle tests
exercise the actual routes, auth middleware, encryption, callback, synchronization,
status, and disconnect for both student roles. They do not prove a live Google
Cloud configuration or make changes to a real student's calendar.

## Student interface

Open **My schedule** as a Normal Student or Advising Student. The connection panel
uses the existing teal theme with a calendar-and-books illustration. It supports
mobile screens and is excluded from the printed/PDF schedule layout.

1. **Connect Google Calendar** requests the consent link with cookies enabled and
   opens Google in the same tab. The university login token stays in the platform;
   the client validates the returned URL before navigating.
2. After Google's callback redirects back, the panel reloads server status before
   showing connection success. It removes the callback query flag from the URL
   while preserving other query parameters and the fragment.
3. **Sync schedule** is available for connected accounts with an active term and a
   processed schedule. It shows progress, prevents duplicate actions, and reports
   the resulting weekly series count and last sync time in Cairo time.
4. Revoked access shows **Reconnect Google Calendar**. Status failures have an
   explicit retry action and do not hide the weekly timetable.
5. **Disconnect** opens the shared confirmation dialog. Failed revocation keeps
   the account visible and permits retry. The confirmation explains that existing
   Google events are preserved.

Staff viewing a student's schedule do not see these controls or request calendar
connection metadata. The frontend uses the shared Axios client and toast system.

From `client`, run `npm run build` and `npm run test:calendar`. Browser tests mock
the API and Google consent navigation; use a real student login and configured
Google test account to verify the live authorization flow.

## Source map

| File | Responsibility |
| --- | --- |
| `server/src/config/googleCalendar.js` | OAuth settings, storage key validation, and university timezone. |
| `server/src/routes/calendar.js` | Student-only API routes and public OAuth callback route. |
| `server/src/controllers/calendarController.js` | Request validation, response handling, connection lifecycle, and sync orchestration. |
| `server/src/services/googleCalendarService.js` | Consent URL and authorization-code exchange. |
| `server/src/services/googleCalendarApi.js` | Account identification, token refresh, authenticated Calendar API calls, and revocation. |
| `server/src/services/calendarScheduleService.js` | Processed schedule loading, recurring-event generation, and reconciliation. |
| `server/src/services/calendarLockService.js` | Per-student expiring operation leases. |
| `server/src/models/CalendarConnection.js` | Encrypted credentials and safe connection/sync metadata. |
| `server/src/models/CalendarOAuthState.js` | Single-use, ten-minute OAuth attempt. |
| `server/src/models/CalendarOperationLock.js` | Unique per-student lock with TTL cleanup. |
| `server/src/utils/calendarTokenEncryption.js` | Authenticated token encryption and decryption. |
| `server/src/app.js` | Calendar route registration and credentialed CORS for the configured frontend. |
| `server/package.json`, `server/package-lock.json` | Luxon dependency for timezone-aware date calculations. |
| `server/.env.example` | Configuration template; real `.env` is unchanged. |
| `client/src/roles/shared/pages/Schedule.jsx` | Mounts the calendar panel on both student schedule pages. |
| `client/src/roles/shared/components/GoogleCalendarPanel.jsx` | Reference-style connection UI, status, sync, reconnect, and disconnect confirmation. |
| `client/src/roles/shared/components/CalendarIllustration.jsx` | Theme-aware calendar/books artwork and Google brand mark. |
| `client/src/roles/shared/hooks/useGoogleCalendar.js` | Authenticated requests, callback feedback, loading/error states, and duplicate-action protection. |
| `client/src/ui/theme.css` | Responsive teal calendar panel and print exclusion. |
| `client/tests/calendar.spec.js` | Browser coverage for both student roles, errors, callback handling, mobile layout, and printing. |

Reference: [Google server-side OAuth](https://developers.google.com/identity/protocols/oauth2/web-server),
[token storage guidance](https://developers.google.com/identity/protocols/oauth2/resources/best-practices),
[Google identity endpoints](https://accounts.google.com/.well-known/openid-configuration),
[secondary calendar creation](https://developers.google.com/workspace/calendar/api/v3/reference/calendars/insert),
[recurring events and timezones](https://developers.google.com/workspace/calendar/api/concepts/events-calendars),
and [Luxon](https://moment.github.io/luxon/api-docs/index.html).
