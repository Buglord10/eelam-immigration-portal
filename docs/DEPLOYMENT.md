# Deployment guide — start to finish

This guide assumes no prior Cloudflare or Discord bot experience. Do the steps in order. Commands are run in the project folder.

You need:

- A **Cloudflare account** (free plan is enough: Workers, D1, R2 free tier)
- A **Discord account** and a Discord server (guild) you manage
- **Node.js 20+** installed
- **Git** (optional, for GitHub)
- The official flag file included at `public/assets/kingdom-of-eelam-flag.png`

> Never commit secrets. `.dev.vars` is git-ignored. Discord settings are entered in the app (on the `/setup` page or in **Admin → Settings → Discord and integrations**), so you do not need to add them as Cloudflare secrets. Cloudflare secrets (`wrangler secret put`) still work as an optional fallback.

---

## 1. Install dependencies and log in to Cloudflare

```bash
npm install
npx wrangler login
```

A browser window opens; approve access.

## 2. Create the D1 database

```bash
npx wrangler d1 create koe-immigration
```

The output contains a `database_id`. Copy it, open `wrangler.jsonc`, and replace:

```jsonc
"database_id": "REPLACE_WITH_YOUR_D1_DATABASE_ID"
```

with your ID. Keep the `binding: "DB"` and `database_name: "koe-immigration"` unchanged.

## 3. Create the R2 bucket

```bash
npx wrangler r2 bucket create koe-immigration-documents
```

If Cloudflare asks you to enable R2 first, open the Cloudflare dashboard → R2 → enable it (a payment method is required even for the free tier). The bucket name must match `wrangler.jsonc` (`koe-immigration-documents`, binding `DOCUMENTS`).

## 4. Apply database migrations

```bash
npm run db:migrate:remote
```

When prompted, confirm with `y`. This creates all tables and inserts the seven default role mappings (with empty role IDs).

## 5. Create the Discord application and bot

1. Go to <https://discord.com/developers/applications> → **New Application**. Name it e.g. "Kingdom of Eelam Immigration". Copy the **Application ID** — this is `DISCORD_CLIENT_ID`.
2. In **OAuth2**, copy the **Client Secret** — this is `DISCORD_CLIENT_SECRET`. Click **Reset Secret** if you cannot see it.
3. In **OAuth2 → Redirects**, add these redirect URLs (replace `<worker-url>` with the URL from step 9, e.g. `https://koe-immigration-portal.<your-subdomain>.workers.dev`; add both if you use a custom domain later):
   - `https://<worker-url>/api/auth/callback`
   - `http://localhost:8787/api/auth/callback` (for local testing)
4. In **Bot**, click **Reset Token** / **Add Bot** and copy the token — this is `DISCORD_BOT_TOKEN`.
5. On the **Bot** page:
   - Under **Privileged Gateway Intents**, you do **not** need any privileged intent (the portal only uses the bot token for role management and DMs).
   - Invite the bot to your server: open **OAuth2 → URL Generator**, select scopes `bot`, and permissions **Manage Roles** and **Send Messages** (plus `View Channels`). Open the generated URL and add the bot to your server.
   - In Discord: **Server Settings → Roles** and drag the bot's role **above** every role it must manage (citizenship, residency, visa, officer roles). A bot cannot add or remove roles that are above its own highest role.
6. Enable **Developer Mode** in Discord (User Settings → Advanced) so you can copy IDs: right-click your server → **Copy Server ID** (`DISCORD_GUILD_ID`); right-click your own avatar → **Copy User ID** (`KING_DISCORD_ID`).
7. Create the roles in your server that the portal will manage, e.g.:
   - Citizen
   - Permanent Resident
   - Visitor
   - Business Visitor
   - Diplomat
   - Authorised Worker
   - Immigration Officer
   Right-click each role → **Copy Role ID**. You will paste these IDs into the portal in step 12.

## 6. Discord settings (entered in the app)

You do not need to add Discord values as Cloudflare secrets or edit `wrangler.jsonc` for them. After the first deploy, open `https://<worker-url>/setup` and paste:

- **Discord Client ID** (Application ID from step 5.1)
- **Discord Client Secret** (step 5.2)
- **Discord Bot Token** (step 5.4) — optional at first, needed for role sync and DMs
- **Discord Server (Guild) ID** (step 5.6)
- **King Discord user ID** (optional, step 5.6) — leave it empty and the first account that signs in becomes King

The setup page also shows the exact OAuth2 Redirect URL to add in Discord (`https://<worker-url>/api/auth/callback`). The values are stored in the portal database, and you can change them later in **Admin → Settings → Discord and integrations**. Secret values are never shown again after saving.

Optional: the same values can still be set as Cloudflare environment variables or secrets (`DISCORD_CLIENT_ID`, `DISCORD_GUILD_ID`, `DISCORD_CLIENT_SECRET`, `DISCORD_BOT_TOKEN`, `KING_DISCORD_ID`). A value saved in the app takes priority; an environment value is used when nothing is saved in the app. `SESSION_SECRET` is not needed: sessions use random tokens stored hashed in D1.

## 7. Check the official flag image

The official flag is included at:

```
public/assets/kingdom-of-eelam-flag.png
```

It is a 1600×842 PNG. Do not rename, redraw or recolour it. The frontend and official documents load `/assets/kingdom-of-eelam-flag.png`. The image is rendered with `object-fit: contain` everywhere. It is already in the repository, so no action is needed; only check that the file exists before you build.

## 8. Build and deploy

```bash
npm run deploy
```

This runs `npm run build` (typechecks the frontend and builds `dist/`) and `wrangler deploy`. Wrangler prints the deployed URL, e.g. `https://koe-immigration-portal.<subdomain>.workers.dev`.

Open that URL. The homepage should load with services from the Worker.

### Custom domain (optional)

Cloudflare dashboard → Workers & Pages → `koe-immigration-portal` → **Settings → Domains & Routes → Add → Custom domain**. After adding it, add `https://<your-domain>/api/auth/callback` to Discord's OAuth2 Redirects (step 5.3). The Worker uses the request origin unless you set the `APP_URL` var, so no code change is needed. If you set `APP_URL`, set it to the custom domain origin (no trailing slash).

## 9. First login (King bootstrap)

1. Open `https://<worker-url>/setup` and save your Discord settings (see step 6).
2. Click **Login with Discord** and approve the Discord prompt.
3. Your account is promoted to level 4 automatically: either because your Discord user ID matches the King Discord user ID, or because it is the first account when no King ID is set.
4. Complete onboarding: enter your Minecraft username.
5. Open **Admin** in the header. You should see all tabs: Applications, National Register, Statistics, Officers, Settings.

If you have already signed in, you can change the Discord values in **Admin → Settings → Discord and integrations**. If login fails, check:
- Redirect URL in Discord exactly matches `https://<worker-url>/api/auth/callback` (no trailing slash)
- The Discord Client ID and Client Secret saved on `/setup` or in Settings → Discord and integrations are correct
- Optional environment values: `npx wrangler secret list` and `wrangler.jsonc` vars
- `APP_URL` is not set to a different host

## 10. Configure Discord role mappings

1. In the portal open **Admin → Settings → Discord role mappings**.
2. Paste the role IDs copied in step 5.7 for each status:
   - Citizen → Citizen role
   - Permanent Resident → Permanent Resident role
   - Visitor / Business Visitor / Diplomat / Authorised Worker → the matching visa role
   - Immigration Officer → Immigration Officer role
3. Leave a mapping empty only if you do not use that role. A missing mapping is reported as a sync error on the record, never guessed.
4. Click **Save role mappings**. Tick **Re-sync Discord roles for all accounts after saving** if members already exist (for example after changing a role ID).

## 11. Review authority settings

In **Admin → Settings**:

- **Services, questions and criteria**: edit names, descriptions, open/closed state, validity days (default and maximum), renewal rules, review intervals, eligibility criteria, conditions and application questions. Save with "Save all services". New applications use the new configuration; submitted applications keep the form they were submitted with.
- **Expiry and reminders**: reminder days before expiry (default `7, 2`), retry attempts/delay, DM attempts and the information-request window.

## 12. Promote officers

1. Ask each officer to sign in once (any Discord account can log in and complete onboarding).
2. As the King, open **Admin → Officers**, search the applicant by Discord username or Minecraft username, choose level 2 (Immigration Officer) or 3 (Senior Immigration Officer), and click **Appoint**.
3. The portal writes the register record, queues a Discord role sync for the Immigration Officer role and shows the sync result. If the sync fails, the message explains why (bot role too low, role ID wrong, member left the server).

## 13. Test the flow

Use a second Discord account (or ask a member):

1. Sign in, complete onboarding, **Apply** for a Visitor Visa, fill the form, upload a test PDF, **Submit**.
2. The applicant gets a website notification and a Discord DM ("Application submitted").
3. As an officer, open **Admin → Applications → the application**, click **Start review**, then **Approve** with a validity period.
4. The portal issues a Visitor Visa document, the applicant receives a DM, and the Visitor role appears in Discord. The applicant downloads the document from the dashboard and scans the QR code to open `/verify/<code>`.

## 14. GitHub and CI (optional)

```bash
git init
git add .
git commit -m "Kingdom of Eelam immigration portal"
git remote add origin https://github.com/<you>/<repo>.git
git push -u origin main
```

The workflow in `.github/workflows/ci.yml` runs typecheck, tests and build on every push/PR. Automatic deployment is disabled by default. To enable it, add repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` and uncomment the deploy step in the workflow. `wrangler.jsonc` contains your real `database_id` (not a secret) so the deploy step in CI uses it directly. These two Cloudflare values are the only secrets GitHub needs: all Discord settings are entered in the app.

## Local development with real Discord login

1. Either start with an empty local database and use the `/setup` page, or `cp .dev.vars.example .dev.vars` and fill in the optional Discord values there. Demo mode (`DEMO_MODE=true`) needs no Discord values at all.
2. For local tests, keep the Discord redirect URL `http://localhost:8787/api/auth/callback` registered, or leave `APP_URL` unset so the Worker uses the request origin.
3. If `wrangler.jsonc` already has real IDs, local D1/R2 use local emulated storage automatically. If you have not created real resources yet, put dummy values (`database_id: "local-dev"`) in `wrangler.jsonc` for local work only — never deploy with them.
4. Run:

```bash
npm run build
npm run db:migrate:local
npm run dev:worker
```

Open <http://localhost:8787>.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| `Cannot find module 'cloudflare:test'` | Run `npm install`; tests need `@cloudflare/vitest-plugin`. |
| `wrangler dev` fails with a D1 error | Replace the placeholder `database_id` in `wrangler.jsonc`, and run `npm run db:migrate:local`. |
| Discord login: `invalid_state` or redirect error | Redirect URL mismatch in the Discord portal, or cookies blocked. Use the exact callback URL. |
| Login says Discord is not configured | Open `/setup` on a new database, or sign in and set the values in Admin → Settings → Discord and integrations. |
| Role sync: "Missing role mapping" | Fill in the role ID in Settings → Discord role mappings, then retry the sync from the register record. |
| Role sync: 403 / "Missing Access" | Bot role is below the role it must manage, or the bot lacks **Manage Roles**. Move the bot role up and retry. |
| DM failed: "DMs are closed" | The member disabled DMs from server members. The website notification is still delivered; the failure is shown on the record. |
| "Not a member of the Discord server" | The account left the server. Role sync cannot work until the person rejoins and the sync is retried. |
| Flag does not show | Check that `public/assets/kingdom-of-eelam-flag.png` exists, then rebuild and deploy. |
| Scheduled jobs not running | The cron trigger is `0 * * * *` in `wrangler.jsonc`. Check **Workers → Logs / Cron events** in the Cloudflare dashboard. |
| Verification page says invalid | The document is `expired` or `superseded` (the page shows the real status); check the code from the QR link. |
