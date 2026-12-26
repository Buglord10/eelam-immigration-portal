# Architecture

## Overview

The portal is a single Cloudflare Worker (`worker/index.ts`) with two entry points:

- `fetch(request, env)` — serves `/api/*` with a small TypeScript router (`worker/router.ts`); everything else is served from static assets in `./dist` (the React SPA, with SPA fallback). `run_worker_first` is limited to `/api/*`, so static files never touch the Worker.
- `scheduled(event, env, ctx)` — runs every hour (`0 * * * *`) to expire items, send reminders, retry failed Discord jobs and clean sessions.

Bindings:

| Binding | Type | Use |
| --- | --- | --- |
| `DB` | D1 | All relational data |
| `file_chunks` (table) | D1 | Uploaded applicant files, stored as binary chunks below 1.5 MB each. No R2 bucket is needed. |
| `ASSETS` | Static assets | Built frontend |
| `ENVIRONMENT` | Var in `wrangler.jsonc` | Runtime mode (`production`) |
| `DISCORD_CLIENT_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`, `DISCORD_GUILD_ID`, `KING_DISCORD_ID` | Optional env vars/secrets | Fallback only: the same values can be saved in the app (`/setup` first-run page or **Admin → Settings → Discord and integrations**) in the `settings` table under key `integrations`. A value saved in the app takes priority. Secret values are never returned by the API. The first account becomes King when no King Discord ID is set. |
| `APP_URL`, `DISCORD_API_BASE` | Optional overrides | Canonical URL / proxy base; tests point these at a fake Discord |

`ensureDefaults()` runs on every `/api/*` request and seeds the default service configuration and expiry settings into `settings` with `INSERT OR IGNORE`, so upgrades add new defaults without overwriting edits made in the admin panel.

## Authentication and sessions

1. `GET /api/auth/login` creates a state value and a PKCE code verifier, stores them in short-lived `HttpOnly` cookies (`koe_oauth_state`, `koe_oauth_verifier`), and redirects to Discord's OAuth2 authorization endpoint.
2. `GET /api/auth/callback` validates the state cookie, exchanges the code (with the verifier) for a token server-side, loads the Discord user (`identify`), and upserts the local `users` row. If the user's Discord ID equals `KING_DISCORD_ID`, level 4 is granted on login. A session is created and the session token is set in the `koe_session` cookie (`HttpOnly`, `SameSite=Lax`, `Secure` on https).
3. Only the **SHA-256 hash** of the session token is stored in `sessions`. A random CSRF token is stored with the session and returned by `GET /api/auth/me` and `GET /api/me/dashboard`. Every mutating request (`POST`, `PUT`, `PATCH`, `DELETE`) must send it in the `X-CSRF-Token` header; otherwise the request fails with 403.
4. Session lifetime is 7 days. A new login rotates the session (old row deleted). Expired sessions are removed by the cron job. Rate limiting (`rate_limits` table) protects login and verification endpoints.
5. Onboarding: after first login the user must set a Minecraft username (unique) before applying. The `immigration_records` row (National Immigration Register ID, e.g. `KOE-XXXXXX`) is created at onboarding and never deleted.

## Permission levels

| Level | Role | Capabilities |
| --- | --- | --- |
| 1 | Applicant | Own applications, own documents, own profile, notifications |
| 2 | Immigration Officer | Level 1 + review/decide standard applications, register, statistics, notes |
| 3 | Senior Immigration Officer | Level 2 + decide sensitive applications, manage officers (levels 1–3), audit log |
| 4 | King / Super Administrator | Level 3 + manage level 4, change settings (services, expiry, role mappings), full audit log |

Rules enforced in the Worker, not only in the UI:

- Each service has `min_reviewer_level` (2 or 3). Level-2 officers cannot decide sensitive services.
- Officers can never review, comment on or decide their **own** application (`permissions.is_owner`).
- A user can only change permission levels strictly below their own, and never their own level. Only level 4 can grant or change level 4.
- Every applicant sees only their own applications; other users' application IDs return 404 to hide existence.
- Settings changes require level 4. The audit log endpoint requires level 3; officer listing requires level 3.

## Application lifecycle

```
draft ──submit──▶ submitted ──start review──▶ under_review ──approve──▶ approved
  │                  │                            │
  │                  ├──request info──────────────┼──▶ additional_info_required ──submit info──▶ under_review
  │                  ├──reject──▶ rejected        └──reject──▶ rejected
  └──withdraw──▶ withdrawn (also allowed from submitted / under_review / additional_info_required)
```

- Questions come from the service definition (`settings` table). When an application is submitted, the Worker stores a **snapshot** of the service definition and the full answers on the application, so later admin edits never change what was submitted. Drafts follow the current definition.
- Each status change writes an `application_events` row and an `audit_logs` row.
- Internal notes (`kind = internal_note`) are never returned to applicants; messages and information requests create website notifications and Discord DM jobs.
- File uploads are validated by size (≤ 5 MB), declared MIME type and **magic bytes** (PDF, PNG, JPEG, WebP), stored in D1 (`file_chunks` table) under an opaque key `uploads/<application>/<upload>`, and only downloadable by the owner or an officer.

## Approval, records and documents

One transaction-like batch (`DB.batch`) performs the approval:

- **Citizenship** approval: `immigration_records.citizenship_status = 'citizen'`, route, grant date; any active visa is superseded (status `superseded`); a **Certificate of Citizenship** document is issued (no expiry).
- **Permanent residency** approval: `residency_status = 'permanent_resident'`, grant date, optional review date; active visas superseded; **Certificate of Permanent Residency** issued.
- **Visa** approval: a new `visas` row with number, type code, validity dates, conditions; only one active temporary visa per person (older active visa is marked `superseded` and its document is superseded). A visa document is issued with the expiry date. `visa_type` stores the service code (`visa_visitor`, `visa_business`, `visa_diplomatic`). Work permits also create a `permits` row and a work permit document.
- Renewals are new applications linked by `renewal_of_application_id`, only allowed when the service permits it and the previous application was approved.
- History rows (visas, residencies, documents, applications) are never deleted; superseded/expired rows keep their dates.

Documents (`worker/documents.ts`):

- Issued document number (e.g. `KOE-VISA-2026-000001`), unique verification code, metadata stored in `documents` (with a JSON payload snapshot).
- The printable HTML (A4 landscape) is rendered on the server with the official flag image (crest + watermark), a QR code generated by `uqr` pointing to `${APP_URL}/verify/<verify_code>`, holder Minecraft username, dates and conditions. The printable HTML is rendered from the D1 document record on demand and downloaded from `GET /api/documents/:id/download` (owner or officer only). No separate archive copy is stored.
- `GET /api/verify/:code` is public and returns only `valid`, `status`, `document_number`, `title`, `doc_type`, `holder_minecraft_username`, `issued_at`, `expires_at`, `checked_at`. Expired or superseded documents show their real status. No full names, Discord accounts or other private data are exposed.

## Discord integration

- API base defaults to `https://discord.com/api/v10`; tests point `DISCORD_API_BASE` to a local fake Discord server.
- **Role mapping**: `discord_role_mappings` holds seven keys (citizen, permanent_resident, visitor, business_visitor, diplomat, authorised_worker, immigration_officer) with Discord role IDs configured by the King in Settings. Empty mappings are reported as configuration errors, never guessed.
- **Reconciliation sync** (`worker/sync.ts`): the desired roles are computed from D1 — highest status wins for status roles (citizen > permanent resident > active visa role), plus `immigration_officer` when `role_level >= 2`. The Worker fetches the member's current roles from Discord, adds missing managed roles and removes mapped roles that are no longer desired. Roles the portal does not manage are never touched. Mapping changes pass `obsoleteRoleIds` so retired roles are removed on re-sync. Discord's role hierarchy rules still apply.
- **Jobs** (`discord_sync_jobs`): every sync and DM is a job with kind, status (`pending`/`processing`/`done`/`failed`), attempts, `next_attempt_at` and `last_error`.
  - Non-retryable errors (bad config, 403, 404 not a member, DM closed) mark the job `failed` and set `immigration_records.discord_sync_status = 'failed'` with a readable error. Approval and documents are **never** rolled back by a Discord failure.
  - Retryable errors (network, 429 with retry-after, 5xx) stay `pending` with backoff and are retried by the hourly cron up to `sync_max_attempts`.
  - Officers can retry from the application or register page (`POST /api/admin/users/:userId/retry-sync`).
- **Friendly errors** (`worker/discord-errors.ts`): HTTP 403 code 50007 → the member has DMs closed; other 403 → bot lacks Manage Roles or the role is above the bot's role; 404 code 10007 → not a member of the server.
- **Notifications**: website notifications are always written first; Discord DMs are separate jobs (e.g. "Application submitted", "Application approved", "expires in 7 days", "expired"). A failed DM never loses the notification.

## Scheduled job (`worker/expiry.ts`)

Every hour, in order:

1. **Expire visas** where `status = 'active'` and `expires_at <= now`: set `expired`, expire/supersede linked documents, clear `current_visa_id`, notify the person, create a DM job, and queue a role sync (temporary role removed).
2. **Expire permits** and their work authorisation documents.
3. **Expire active residencies' review** — residency itself is permanent; only `review_due_at` is informational.
4. **Expire documents** past `expires_at` and mark their status.
5. **Expiry reminders**: for each active visa/permit, if `expires_at - now` is within one of `reminder_days` (default `[7, 2]`), send a notification and DM once. A `notifications` uniqueness check (kind + application/visa + reminder stage) prevents duplicates on repeated runs.
6. **Retry Discord jobs** that are `pending` and due, respecting `sync_max_attempts`/`dm_max_attempts` and `sync_retry_seconds`.
7. **Cleanup**: delete expired sessions and stale rate-limit rows.

Citizenship and permanent residency are never removed when a visa or permit expires; only the temporary role is removed.

## Frontend

- React 19 + React Router 7 + Tailwind CSS v4 (`@theme` palette). No state library: `AuthProvider` loads `/api/auth/me` once and exposes `me`, `csrf`, `refresh`, `logout`, `isOfficer`, `isSenior`, `isKing`. Pages call `api()` (`src/lib/api.ts`), which adds the `X-CSRF-Token` header automatically.
- Routes: `/`, `/login`, `/onboarding`, `/verify`, `/verify/:code`, `/dashboard`, `/apply`, `/applications/:id`, `/admin`, `/admin/applications/:id`, `/admin/register`, `/admin/register/:userId`, `/admin/statistics`, `/admin/officers`, `/admin/settings`, and a friendly 404.
- Branding: flag image at `/assets/kingdom-of-eelam-flag.png` in a header and footer; colours green `#006A44`, gold `#FFBE29`, burgundy `#8D153A`, orange `#EB7400` used sparingly. No generic blue/purple themes. The design avoids using all four flag colours in a single component.
- Admin pages re-check permission levels and show a clear "Access restricted" card; the Worker enforces the same rules.

## Error handling

- API errors use a consistent JSON shape: `{ error: { code, message, details? } }`. Zod validates all request bodies and returns field details.
- Unexpected errors are logged and return a generic 500 without leaking internals.
- `ApiError` in the frontend exposes `status`, `message` and `details`; forms show field errors from `details`.
