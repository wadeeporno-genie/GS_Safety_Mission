# GS Hazard Hunt — Architecture and operating notes

## Runtime design

The application has one browser frontend and one shared server API. Its production target is Netlify. Local development runs the same API logic with SQLite and local image files; it does not emulate production authentication by granting a default administrator role.

| Component | Production | Local development |
| --- | --- | --- |
| Frontend | Files built from `public/` into `dist/` | `public/` served by the project dev server |
| Request handler | Modern Netlify Function in `netlify/functions/api.mjs` | Node HTTP adapter around `server/api.mjs` |
| Records | Netlify Database, PostgreSQL | Node `node:sqlite`, persistent local database |
| Uploaded photos | Netlify Blobs store `gs-hazard-images` | Local image directory |
| Authentication | HttpOnly cookies; server runtime secrets | Same API with secrets from local `.env` |
| Sample scenes | Original SVG assets in `public/assets/` | Same assets |

The build also places the standalone Thai administration guide at `/guide.html`.

## Record model

`hazard_records` stores a text key, JSON payload, integer version, and update timestamp. Production schema is owned by SQL migration files under `netlify/database/migrations/`. Runtime request handlers do not run production schema migrations.

- `config`: current activity settings, stages, and hidden hotspots.
- `p:<hash>`: participant registration, hashed authentication values, full configuration snapshot, current stage, accepted clicks, and completed stage results. The hash derives from activity ID and normalized employee ID, so a database uniqueness constraint prevents a second registration for the same employee in the same activity.
- `rate:<category>:<hash>`: persisted rate limit windows and counts.

One participant's game state lives in one versioned record. Mutations read a version and execute a parameterized conditional `UPDATE ... WHERE key = ... AND version = ...`. A concurrent update causes a reread and retry. Correct/wrong target IDs and click request IDs are checked within the mutation so simultaneous or retried requests do not add the same target's points repeatedly.

This design deliberately uses the SQL database for score changes. Blobs is used only for photo bytes and content type metadata.

## Game semantics

Coordinates are fractions of the source image. `x` and `y` range from 0 to 1; circle radius `r` is a fraction of image width. Hit testing preserves a circular region in actual image pixels:

```text
distance = hypot(click.x - zone.x,
                 (click.y - zone.y) * imageHeight / imageWidth)
hit = distance <= zone.r
```

The validation layer rejects overlapping hotspot circles. A stage must contain at least one correct target. Correct targets have positive point values; wrong targets store a nonnegative deduction magnitude. A click outside all targets applies the activity's `missPenalty`.

After each accepted scored click, the stage score is clamped to a minimum of zero. The ordering therefore matters when a penalty occurs before any points are earned. The total score is the sum of completed stage scores plus the active stage score. There is no time bonus.

The server records `startedAt` and `deadline`. Refreshing the browser does not reset either value. A correct hit received at or after the deadline is rejected as expired. Finishing all correct targets, explicit submission, or expiry closes the current stage and unlocks the next. Completed stage results include answers with persisted `found` and `selected` booleans for review; unfinished stages never expose their hotspot coordinates through public configuration or player state.

Configuration is snapshotted when the participant registers, including stage order, image URLs, point values, and times. Administration edits apply to later registrations. Start a new activity ID when all competitors must use the same revised rules.

## Authentication and data exposure

- `ADMIN_PASSWORD`: at least 12 characters; compared on the server. There is no built-in production password.
- `SESSION_SECRET`: at least 32 characters; signs administrator session data. New registration fails closed until both required administrator settings are valid.
- Administrator cookie: HttpOnly, SameSite=Strict, Secure on HTTPS, eight-hour duration.
- Player cookie: opaque random token with a server-stored hash, HttpOnly, SameSite=Strict, Secure on HTTPS, fourteen-day duration.
- Registration returns a random 10-character resume code once. Resume requires both employee ID and that code. The code is stored as a hash. Resuming rotates the player token and invalidates the prior device's session.
- Mutating endpoints require a same-origin `Origin` header. Administrative APIs require administrator authentication.
- The live monitor requires the administrator cookie or a configured `MONITOR_TOKEN` of at least 24 characters.
- A shared monitor URL uses a fragment, `/monitor#token=...`; the frontend sends the token as `X-Monitor-Token`. The token should not be copied into analytics or third-party URLs. The API accepts a query token for compatibility, but the header route is preferred.
- Monitor payloads contain display name, department, and game progress. Employee ID and full registration name are available only in the administrator report and the participant's own authenticated state.
- Employee IDs are self-reported. The application does not authenticate against the company's HR system or SSO.

Configuration and uploaded activity photos are intended to be visible to players. Uploaded images have unguessable IDs but are served without player authentication when their URL is known. Use activity photos suitable for the audience; this is not a private document storage service.

## Images and configuration validation

The upload endpoint accepts JPEG, PNG, and WebP, validates the file signature, and enforces a 4 MiB file limit. User-supplied SVG is rejected. Uploaded filenames are generated on the server and do not use the submitted original filename. The configuration accepts packaged static assets or the application's generated image API paths.

Other bounds include 1–30 stages, 1–60 hotspots per stage, at least one correct hotspot per stage, 10–3,600 seconds per stage, and integer score values within the validated range. The front end should use the same bounds, but server validation remains authoritative.

## Reports and monitor

The administrator participant list, CSV, and monitor use the current configuration's activity ID. Records from older activities remain stored. Export results before switching activities; restore the exact older activity ID to inspect its results. Editing an activity can produce participant snapshots with different maximum scores, so use separate activity IDs for separate competitions.

CSV includes UTF-8 BOM, RFC-style quoting, and protection for player text beginning with characters that spreadsheet software can interpret as formulas. Dates are formatted in `Asia/Bangkok`. Stage columns include score, found targets, and elapsed time for completed stages.

The monitor polls the backend. It is an activity display, not a guaranteed instant event stream. An expired active stage is finalized when the relevant state or report is next requested; its effective end time remains its original deadline.

## Deployment

Use the project's `netlify.toml` and the entire source project. The current signed-in Netlify Drop flow accepts a project folder or ZIP and can run the required build without a Git repository. Package `package.json` and `netlify.toml` at the archive root, or extract the ZIP and select the directory containing them. Remain signed in: anonymous Drop publishes files as-is. Inspect the deployment logs to confirm dependency installation, `npm run build`, publishing from `dist/`, Functions bundling, and database migration. Set runtime secrets, then create a new deployment on the same project. A connected Git repository is the continuous-deployment option; the current Netlify CLI is another full-project route. Publishing only `dist/` does not install the server functions and database schema. A successful static page load is not a substitute for verifying the deployed API and data writes.

Netlify Database automatically provisions a database for a project using `@netlify/database` and applies repository migrations as part of deployment. Availability depends on a Credit-based Netlify plan. Runtime secrets must be configured through Netlify's environment variable controls with Functions scope. Values from `netlify.toml` are not a substitute for Functions runtime secrets.

Run `npm run check` to validate the release structure and JavaScript syntax, and `npm test` for game/API tests. Local tests do not verify a Netlify account's plan, deployment, database provisioning, or real-world simultaneous player capacity. Complete a real deployment smoke test before inviting an event audience.

## Practical scale and maintenance

The current implementation stores complete participant snapshots and reads participant records for activity reports. This is suitable as a straightforward activity system, but has not been load tested for a specified large audience. If operating sustained large campaigns, add indexed campaign columns, paginated reports, periodic aggregate queries, and measured load tests before increasing traffic.

The application does not silently delete old participants, rate-limit records, or orphaned uploaded photos. Establish a deliberate retention/export process according to the organizer's requirements before adding any cleanup task. There is no automated retention job in this release.

When rotating administrator credentials, also rotate `SESSION_SECRET` if immediate invalidation of existing administrator cookies is required. Keep each environment's secrets distinct. Re-deploy after runtime secret changes. Back up through the Netlify Database controls and retain CSV exports for event reporting.

## Primary platform references

Checked 2026-11-27:

- [Netlify Database overview](https://docs.netlify.com/build/data-and-storage/netlify-database/)
- [Netlify Database getting started](https://docs.netlify.com/build/data-and-storage/netlify-database/getting-started/)
- [Netlify Database API](https://docs.netlify.com/build/data-and-storage/netlify-database/api/)
- [Database migrations](https://docs.netlify.com/build/data-and-storage/netlify-database/migrations/)
- [Modern Netlify Functions](https://docs.netlify.com/build/functions/get-started/)
- [Functions environment variables](https://docs.netlify.com/build/functions/environment-variables/)
- [Netlify CLI deploy reference](https://cli.netlify.com/commands/deploy/)
- [Create deploys: signed-in drag and drop](https://docs.netlify.com/deploy/create-deploys/#drag-and-drop)
- [Netlify Drop Quickstart](https://docs.netlify.com/start/quickstarts/netlify-drop-quickstart/)
