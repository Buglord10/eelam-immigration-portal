# Kingdom of Eelam — Immigration and Citizenship Portal

Official immigration portal of the Kingdom of Eelam. Applicants sign in with Discord, complete citizenship, visa, work permit and residency applications, upload documents, receive website notifications and Discord direct messages, and download official documents with a QR verification page. Immigration Officers, Senior Officers and the King manage applications, the National Immigration Register, statistics, officers and authority settings from the portal.

The whole product is **one Cloudflare Worker**:

- **React + TypeScript + Tailwind CSS** frontend (built with Vite, served as Worker static assets from `./dist`)
- **Worker API** (`/api/*`) written in TypeScript
- **Cloudflare D1** (SQLite) for all data, including uploaded files (stored as binary chunks)
- **Cron trigger** (every hour) for visa/permit expiry, reminders, role sync retries and session cleanup
- **Discord OAuth2** (Authorization Code + PKCE, server-side) for login and **Discord Bot API** for role synchronisation and direct messages

## Quick start (local)

Requirements: Node.js 20+ (22 recommended), npm, a Cloudflare account (free) and `openssl` (optional, for a session secret).

```bash
npm install
cp .dev.vars.example .dev.vars      # fill in Discord values (see docs/DEPLOYMENT.md)
npm run build                        # builds ./dist
npm run db:migrate:local             # creates the local D1 database and applies migrations
npm run dev:worker                   # http://localhost:8787 — full app (API + built frontend)
```

For UI development with hot reload, run `npm run dev:worker` in one terminal and `npm run dev` in another. Vite runs on http://localhost:5173 and proxies `/api` to port 8787.

> `wrangler.jsonc` ships with placeholder IDs (`REPLACE_WITH_...`). For local work you can replace them with dummy values (`local-dev`, `0`) or create the real D1 database first (see `docs/DEPLOYMENT.md`). Discord login only works with real Discord credentials in `.dev.vars`, and the OAuth redirect URL must be registered in the Discord Developer Portal.

### Flag image

The official flag is included at:

```
public/assets/kingdom-of-eelam-flag.png
```

The UI and official documents reference `/assets/kingdom-of-eelam-flag.png`. The flag is always rendered with `object-fit: contain` and is never redrawn, recoloured or stretched. Do not replace, recolour or stretch it.

## Commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Vite dev server with hot reload (port 5173, proxies `/api` to 8787) |
| `npm run dev:worker` | Local Worker with D1, cron and built frontend (port 8787) |
| `npm run build` | Typecheck the frontend and build `./dist` |
| `npm run preview` | Build, then run the Worker locally on port 8787 |
| `npm run typecheck` | Typecheck frontend and worker (including tests) |
| `npm test` | Run the full integration test suite in the real workerd runtime |
| `npm run db:migrate:local` | Apply migrations to the local D1 database |
| `npm run db:migrate:remote` | Apply migrations to the production D1 database |
| `npm run deploy` | Build and deploy the Worker to Cloudflare |

## Features

**Public**
- Home page with live services, requirements and FAQs loaded from the Worker
- Document verification page `/verify` (and `/verify/<code>`) with QR code target; shows only validity, status, document number, title, type, holder Minecraft username and dates — no private data

**Applicants (permission level 1)**
- Discord login, first-login onboarding (Minecraft username, optional full name)
- Dashboard: register ID, immigration status, current visa, residency, applications, notifications, documents, Discord sync status
- Apply for any active service; drafts, autosave-friendly question forms built from admin-managed questions, file uploads (PDF/PNG/JPEG/WebP, magic-byte checked, max 5 MB)
- Submit, withdraw, respond to additional information requests, apply for renewals
- Download issued documents (printable A4 HTML with flag, QR code and conditions)

**Immigration Officers (level 2+)** — `/admin`
- Applications list with search, filters, sorting and pagination
- Application detail: answers, uploads, notes and applicant messages, timeline, documents, Discords sync log
- Start review, request additional information, approve (with validity period for visas), reject
- National Immigration Register: search, per-person record, full visa/permit/residency/document/application history, Discord sync state and manual retry
- Statistics: totals, status breakdown, monthly trend chart, figures per service, citizenship by route
- Recent audit activity preview

**Senior Immigration Officers (level 3+)**
- Decide sensitive applications (citizenship founding/naturalisation/special, diplomatic visas, permanent residency)
- Manage officers: appoint applicants, change permission levels (up to level 3)
- Also see the full audit log entry point (level 4)

**King / Super Administrator (level 4)**
- Everything above, plus change level 4 accounts and access Settings
- Settings: services (names, descriptions, open/closed, validity, renewal rules, review intervals, eligibility, conditions, questions), expiry and reminder settings, Discord role mappings with optional full re-sync, audit log

**Automation (cron, every hour)**
- Expires visas and work permits, withdraws work authorisations, expires official documents
- Sends 7-day and 2-day expiry reminders (configurable, never duplicated)
- Removes temporary Discord roles on expiry; keeps citizenship and permanent residency
- Retries failed Discord role syncs and DMs with backoff
- Cleans up expired sessions

## Project layout

```
worker/                 Cloudflare Worker (API, auth, Discord, documents, cron)
  routes/               HTTP route modules (auth, public, applicant, admin, shared)
migrations/             D1 SQL migrations (schema + default role mappings)
src/                    React frontend
  pages/                Public, applicant and admin pages
  components/           Layout and UI primitives
  lib/                  API client, auth context, types, formatting
tests/                  Vitest integration tests (real workerd, D1, fake Discord)
docs/                   Architecture, database schema, deployment guide
public/assets/          Official flag image (kingdom-of-eelam-flag.png)
wrangler.jsonc          Worker configuration (D1, assets, cron, vars)
```

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — how the system works, auth, permissions, Discord sync, documents, expiry jobs
- [docs/SCHEMA.md](docs/SCHEMA.md) — D1 tables and relationships
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) — step-by-step Cloudflare, Discord, GitHub and first-run setup

## Tests

```bash
npm test
```

The suite runs the Worker in the real workerd runtime with a real D1 binding (through Miniflare) and a fake Discord HTTP server. It covers authentication and CSRF, the application lifecycle, permission levels, document generation and verification, Discord role sync/DMs/rate limits, expiry and reminders, the scheduled handler, admin settings, officer management, statistics and audit logging.

## Configuration you must supply

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for exact steps. In short:

1. Cloudflare account; D1 database created; its ID put in `wrangler.jsonc`. Uploaded files are stored in D1 too, so you do not need R2 or a payment method.
2. Discord application and bot. After the first deploy, open `/setup` and paste the Client ID, Client Secret, Bot Token and Server (guild) ID. You can change them later in **Admin → Settings → Discord and integrations**. Role IDs are set in **Admin → Settings → Discord role mappings**.
3. The King account: leave the King Discord user ID empty and the first account that signs in becomes King, or enter your Discord user ID on `/setup` / in Settings.
4. Optional: Cloudflare environment variables and secrets still work as a fallback for the Discord values. A value saved in the app takes priority.
5. GitHub repository (optional, for CI). To deploy from GitHub, the only repository secrets needed are `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
