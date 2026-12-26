# Setup: accounts, environments, deploy

Updated 2026-12-25 against the code and workflows in this repo. Each step names where its facts come from. Items under **Owner decision** need a choice before the step. Items under **Not verified** are not checked here. Wrangler config and deploy are in the repo; this file does not edit them.

Environments: `dev`, `qa`, `production`. Branches: `release/dev`, `release/qa`, `release/production` (see `.github/workflows/deploy.yml`).

## 0. Owner decisions

1. **DNS for `bytefwd.tech`**: move the whole zone to Cloudflare (recommended, section 6, option A), or keep DNS where it is (option B, no Worker custom domains).
2. **Player hostname**: `play-phirse.bytefwd.tech`. `phirse.bytefwd.tech` is the landing page, built and hosted from the ByteFwd repo.
3. **Dashboard hostnames**: cafe owners `dashboard-phirse.bytefwd.tech`, Super-Admin `admin-phirse.bytefwd.tech` (section 5). All three are set in the production block of `apps/api/wrangler.jsonc`.
4. **Resend sending subdomain**: `send.bytefwd.tech`, verified in Resend on 2026-12-26 (section 7). It matches the code default `EMAIL_FROM`.
5. **Dev and QA addresses**: the predictable `workers.dev` URLs (proposed, section 5) or custom hosts.
6. **Google**: one OAuth client per environment (proposed) or one client for all (section 4).

Deploy checks: the first step of `deploy.yml` refuses a placeholder `PLAYER_ORIGIN` or `DASHBOARD_ORIGIN` in `apps/api/wrangler.jsonc` (checked by a dry run). The build steps refuse empty or placeholder GitHub variables, but only after migrations and the API deploy have run (section 12). Items 1, 4 and 6 are not checked by the workflow. Items 2, 3 and 5 must be decided and written into the config before the first deploy.

## 1. Prerequisites

- Node 24 (the version in `deploy.yml` and `ci.yml`).
- pnpm 12.8.1 (the version in `deploy.yml` and `ci.yml`, which the lockfiles were written with).
- Docker, for `pnpm dev:db:*`, `pnpm test:db` and `tests/fullstack`.
- Microsoft Edge for the headless smoke test on your machine, or set `BROWSER_CHANNEL=chrome`. CI uses its own Chromium (section 11).
- Accounts: Cloudflare (with R2 enabled, card on file, per `docs/PROGRESS.md`), Neon, Google Cloud, Resend, Razorpay, GitHub.
- Sarvam and Razorpay keys are entered in the Super-Admin screen, not in the environment (section 8).

## 2. Neon databases (INF-2)

1. Create three Neon projects: dev, QA, production.
2. For each project, take the **direct** (non-pooled) connection string. It is `DATABASE_URL_DIRECT` in GitHub, and `DATABASE_URL` in your shell for the CLI steps. Neon's Connect dialog shows it when **Connection pooling** is deselected.
3. For Hyperdrive, create a dedicated role in each project that can read and write rows but not change the schema: `neon roles create --name hyperdrive-user --access read_write --database phirse --project-id <id>`. Without `--access`, the role joins `neon_superuser`. The scoped role covers the tables the database owner owns, now and later, so run migrations as the owner. In the Neon connection details, pick the role and **uncheck connection pooling**, as Cloudflare's Neon guide says. Use that string for Hyperdrive (section 3). The CLI prints the password when it creates the role; with a second role in the project, `neon connection-string` needs `--role-name`. This differs from the wording in the REL-1 brief ("Hyperdrive uses the URL"): the Cloudflare guide asks for the non-pooled string.
4. Keep connection strings in GitHub environment secrets and your shell only. Do not write them to a file.

Source: Cloudflare, "Connect Hyperdrive to a database" (Neon partial), https://developers.cloudflare.com/hyperdrive/ (context7 `/cloudflare/cloudflare-docs`). Direct string for `pg_dump`: Neon "Creating a backup with pg_dump" (context7 `/websites/neon`).

## 3. Cloudflare resources (INF-1)

Names from `apps/api/wrangler.jsonc`, `apps/player/wrangler.jsonc` and `apps/dashboard/wrangler.jsonc`:

| Env | API Worker | Player Worker | Dashboard Worker | Queues (campaigns, DLQ) | R2 bucket |
| :-- | :-- | :-- | :-- | :-- | :-- |
| dev | `phirse-api-dev` | `phirse-player-dev` | `phirse-dashboard-dev` | `phirse-campaigns-dev`, `phirse-campaigns-dlq-dev` | `phirse-images-dev` |
| qa | `phirse-api-qa` | `phirse-player-qa` | `phirse-dashboard-qa` | `phirse-campaigns-qa`, `phirse-campaigns-dlq-qa` | `phirse-images-qa` |
| production | `phirse-api` | `phirse-player` | `phirse-dashboard` | `phirse-campaigns-production`, `phirse-campaigns-dlq-production` | `phirse-images-production` |

**Dev is done (2026-12-26):** both queues, the bucket and the Hyperdrive config `phirse-dev` (caching disabled, role `hyperdrive-user`) exist, and the `dev` block of `apps/api/wrangler.jsonc` has its id. Nothing is deployed. QA and production still need steps 1 to 3.

Steps, from `apps/api`, after `pnpm install` and `pnpm exec wrangler login`:

1. Create the queues and buckets with the names above, for example:
   ```
   pnpm exec wrangler queues create phirse-campaigns-dev
   pnpm exec wrangler queues create phirse-campaigns-dlq-dev
   pnpm exec wrangler r2 bucket create phirse-images-dev
   ```
2. Create one Hyperdrive config per environment, with caching disabled and the Neon non-pooled string from section 2:
   ```
   pnpm exec wrangler hyperdrive create phirse-dev --connection-string="<dev non-pooled URL>" --caching-disabled
   ```
   `--caching-disabled` is required here: Hyperdrive does not clear cached reads when the app writes, so cached reads can be stale (Cloudflare Hyperdrive docs, query caching). Copy the id Wrangler prints.
3. Replace the `phirse-dev-placeholder` id (each marked `TODO(INF-1)`) in `apps/api/wrangler.jsonc`: the `qa` and `production` blocks, each with its own environment's id. The top-level `hyperdrive` block (used by `pnpm dev`) still has the placeholder. The deploy workflow does **not** check this id, so a placeholder reaches `wrangler deploy`. Whether `wrangler dev` needs a real id when `localConnectionString` is set is **not verified**.
4. Durable Objects (`RATE_LIMITER`) and their `v1` migration are created by the first deploy from the config. Nothing to create by hand.
5. Workers are created by the first `wrangler deploy --env <env>` (section 12). The config has no routes, so each Worker gets a `workers.dev` URL by default (Cloudflare Workers docs: `workers_dev` defaults to true when there are no routes).
6. **Custom domains (production, when you use a custom host).** The repo has no `routes` in any of the three Wrangler configs. Before the first production deploy, add to the `production` block of `apps/player/wrangler.jsonc`: `"routes": [{ "pattern": "play-phirse.bytefwd.tech", "custom_domain": true }]`, and to that of `apps/dashboard/wrangler.jsonc` the same form for both `dashboard-phirse.bytefwd.tech` and `admin-phirse.bytefwd.tech`. This needs an active zone (section 6). Adding `routes` turns off the `workers.dev` URL unless `"workers_dev": true` is also set (Cloudflare: `workers_dev` defaults to false when routes exist). Without the custom domain the app is served from `workers.dev`, while the origin guard expects the custom host, and every write gets a 403. This is a config change for the lead.
7. Set `PLAYER_ORIGIN` and `DASHBOARD_ORIGIN` in each environment block of `apps/api/wrangler.jsonc` **before the first deploy**. They must be the exact origins the apps are served from (scheme, host and port). The API's origin guard answers 403 to every write from any other origin, so a wrong value blocks admin, owner and player writes, including sign-in. The dev and QA values are still placeholders (`example.invalid`) in the repo; the deploy refuses them (section 12).
   - Dev and QA on `workers.dev`: the URL is `https://<worker name>.<your workers.dev subdomain>.workers.dev` (Cloudflare: `<YOUR_WORKER_NAME>.<YOUR_SUBDOMAIN>.workers.dev`). The worker name is fixed by the config, so the URL is known before the first deploy. Your subdomain is shown in the Cloudflare dashboard (Workers and Pages). For example `https://phirse-player-dev.<your-subdomain>.workers.dev`.
   - The same origins go into the GitHub variables `PLAYER_ORIGIN` and `DASHBOARD_ORIGIN` for each environment (section 12). The workflow does not compare them with `wrangler.jsonc`, so keep them equal.

Sources: Cloudflare Hyperdrive docs (`--caching-disabled`), Workers `workers.dev` and `workers_dev` docs (context7 `/cloudflare/cloudflare-docs`, `/llmstxt/developers_cloudflare_workers_llms_txt`).

## 4. Google sign-in (OAuth client)

The app signs customers in with Google only. The code (`apps/api/src/auth/google.ts`) requests scope `openid email` and sends the browser to `https://accounts.google.com/o/oauth2/v2/auth`.

1. In Google Cloud, create a project (or use one for all environments) and set the OAuth consent screen: user type External, app name PhirSe, support email hello@bytefwd.tech, scopes `openid` and `email`.
2. While the publishing status is **Testing**, only the accounts you list as test users can sign in, and refresh tokens expire sooner. Add test accounts for dev and QA. Moving to production needs the app published; whether Google asks for verification for `openid email` is **not verified**.
3. Create an OAuth client ID, application type **Web application**, one per environment (proposed). Authorised redirect URI, per environment: `${PLAYER_ORIGIN}/v1/auth/google/callback`.
   - Production: `https://play-phirse.bytefwd.tech/v1/auth/google/callback`.
   - Dev and QA: the player origin of that environment (section 3, step 6).
   - Local runs: `http://localhost:5173/v1/auth/google/callback`. Google exempts localhost from HTTPS.
   The URI must match exactly, including scheme and any trailing slash (Google's OAuth docs, "Redirect URI validation rules" and the `redirect_uri` parameter).
4. Put the client ID and secret into the GitHub environment secrets `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. For a local run with real Google, also put them in `apps/api/.dev.vars`. Mock mode does not call Google.

Not verified: whether the consent screen asks for authorised domains for `play-phirse.bytefwd.tech` or `workers.dev`; whether Google accepts `workers.dev` hosts (its rules require the host's TLD to be on the public suffix list).

## 5. Hostnames

Universal SSL (Cloudflare) covers the apex and first-level subdomains on a full-setup zone. It does **not** cover deeper hosts. Cloudflare docs: "Universal SSL covers your apex domain and first-level subdomains" and "`dev.docs.example.com` - No".

- **Production hosts:** player `play-phirse.bytefwd.tech`, cafe dashboard `dashboard-phirse.bytefwd.tech`, Super-Admin `admin-phirse.bytefwd.tech`. Each is one level under `bytefwd.tech`, so Universal SSL covers it. The last two serve the same dashboard Worker; `ADMIN_ORIGIN` makes the API accept Super-Admin writes only from the admin host. `phirse.bytefwd.tech` is the landing page, hosted outside this repo.
  - A host one level below `phirse`, such as `dashboard.phirse.bytefwd.tech`, is two levels below `bytefwd.tech`. **It is not covered by Universal SSL.** Covering it needs Total TLS or an advanced certificate (Cloudflare's Advanced Certificate Manager, a paid add-on).
- To attach a custom host to a Worker, Cloudflare needs an active zone (section 6). The Wrangler form is `routes = [{ pattern = "<host>", custom_domain = true }]`, which the repo does not have yet. Adding it is a config change for the lead.
- **Dev and QA:** the `workers.dev` URLs in section 3, step 6 (proposed), or custom hosts (owner decision).

## 6. Domain `bytefwd.tech` and DNS (Cloudflare)

Facts, from the earlier REL-1 check against Cloudflare docs (context7 `/cloudflare/cloudflare-docs`). They were not re-checked in this pass.

- **Plans.** Full setup (Cloudflare as primary DNS) is the only setup on Free and Pro. CNAME (partial) setup needs Business or Enterprise. Subdomain setup (delegating `phirse.bytefwd.tech` to its own zone) needs Enterprise.
  So on Free you cannot keep the apex DNS elsewhere and delegate only a subdomain. "Delegate only a subdomain" is **not available** on the current plan.
- **Workers custom domains need an active Cloudflare zone.**
- **Adding the zone** scans and imports existing DNS records. The scan is not complete (custom DKIM names, for example, can be missed). Review the list and add any missing record before changing name servers.
- **Name servers.** At the registrar, remove the current authoritative name servers and add the two Cloudflare assigns, copied exactly. Registrars can take up to 24 hours. The zone becomes Active after that.
- **DNSSEC.** If DNSSEC is on at the current registrar, turn it off (remove the DS records) before changing name servers, or the domain can become unreachable. Re-enable it through Cloudflare afterwards.
- **Universal SSL** is issued after the zone is Active.

**Owner decision (section 0, item 1).** Option A is recommended.

*Option A: whole zone to Cloudflare.*
1. Before anything changes, copy every current record from the current DNS provider (the .TECH registrar panel). Include MX, SPF (TXT), DKIM, DMARC and any site records.
   - **The landing page and email are live on this zone.** Carry over the `phirse` CNAME to Vercel (set it to DNS only) and the Zoho MX records, or `phirse.bytefwd.tech` and email stop working. Carry over the four Resend records in section 7 too, or app email stops.
2. In Cloudflare: Onboard a domain, enter `bytefwd.tech`, choose the Free plan. Review the imported records against the copy from step 1 and add anything missing.
3. Check that the Resend records from section 7 are in the zone. They are DNS only, not proxied.
4. Turn off DNSSEC at the current registrar if it is on.
5. Replace the name servers at the registrar with the Cloudflare pair.
6. When the zone is Active, send a test email to yourself to check mail still arrives. Then re-enable DNSSEC through Cloudflare if wanted.

*Option B: DNS stays at the current provider.* No Worker custom domains on Free. The player and dashboard run on their `workers.dev` URLs, and the `-phirse.bytefwd.tech` app hosts are not served. Resend's records go at the current provider. This choice needs a decision on the site name first.

Not verified: the full list of current records, and the DNSSEC state.

## 7. Resend (email)

Email is for owner email verification, password reset and campaign mail (offers and marketing go to email only). Customers sign in with Google and do not get login codes by email or phone.

1. **Done on 2026-12-26.** The sending domain `send.bytefwd.tech` is in Resend (free plan, region Tokyo) and verified. Open and click tracking are off.
2. These records are in the `.TECH` registrar panel. Names are relative to `bytefwd.tech`. Keep them, DNS only if the zone moves to Cloudflare (Resend warns that proxying a CNAME blocks verification).

   | Type | Name | Value |
   | :-- | :-- | :-- |
   | TXT | `resend._domainkey.send` | the DKIM key shown in Resend, Domains |
   | CNAME | `rsend.send` | `rsend-apne1.forge.rmta.net` |
   | CNAME | `send.send` | `send.forge.rmta.net` |
   | TXT | `_dmarc` | `v=DMARC1; p=none;` |

3. `_dmarc` covers all of `bytefwd.tech`, including the Zoho mail. `p=none` only monitors and rejects nothing.
4. A different account or region gets different values. Copy what Resend lists.
5. **`EMAIL_FROM` must use the verified domain.** The code default is `PhirSe <hello@send.bytefwd.tech>` (`apps/api/src/providers/resend.ts`, `DEFAULT_EMAIL_FROM`). Every email also sets `Reply-To: hello@bytefwd.tech`, because `send.bytefwd.tech` receives no mail. If the sending subdomain is `send.bytefwd.tech`, you do not need to set `EMAIL_FROM`; `deploy.yml` does not set it. Set it per environment only for a different subdomain, for example `PhirSe <noreply@<subdomain>.bytefwd.tech>`.
6. Create an API key in Resend with **Sending access**, limited to `send.bytefwd.tech`; the app only calls `POST /emails`. Put it in the GitHub environment secret `RESEND_API_KEY` and, for a live local run, in `apps/api/.dev.vars`. The local key is made, and Resend accepted a test send to `delivered@resend.dev` with it (2026-12-26). The free-plan limits are **not verified**.
7. Webhook: in Resend, Webhooks, add an endpoint `https://<player origin>/v1/webhooks/resend`. Use the player origin: the player Worker forwards `/v1/*` to the API (`apps/player/worker/index.ts`), and that is the public path this plan uses. The API Worker also has its own `workers.dev` URL by default, which this doc does not use. Events: `email.complained` and `email.bounced`. The code acts only on complaints and permanent bounces (`apps/api/src/webhooks/resend.ts`). Copy the signing secret (starts with `whsec_`) into the GitHub environment secret `RESEND_WEBHOOK_SECRET`.
   Sources: Resend docs (context7 `/websites/resend`): webhook create endpoint, `email.complained`, `email.bounced`, signing secret `whsec_`, and the domain records.

## 8. Razorpay and Sarvam (not env vars)

Neither key is read from the environment. The Super-Admin enters them in the **AI and integrations** screen (`/admin/integrations` in the dashboard). They are stored encrypted with `ENCRYPTION_KEYS` in the `platform_secrets` table (`apps/api/src/admin/integrations.ts`).

- **Sarvam:** enter `SARVAM_API_KEY` on that screen. Choose the model there too. Use its test button to check the key.
- **Razorpay:** enter `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` on the same screen. Orders are created by `apps/api/src/billing.ts` through `apps/api/src/providers/razorpay.ts`, with these keys read from the database. Payments are not mock-only: outside mock mode the live path is connected.
  - Razorpay dashboard, Webhooks: add `https://<player origin>/v1/webhooks/razorpay` (the route in `apps/api/src/app.ts`), with the secret equal to `RAZORPAY_WEBHOOK_SECRET`, and subscribe to the **`order.paid`** event. The code acts only on `order.paid` (`handlePaymentWebhook` in `billing.ts`): it marks the order paid, records any coupon use and extends the plan. Other events are checked for the signature and then ignored. The dashboard labels for these steps are **not verified**.
  - **Automatic capture (owner step, before live payments).** In the Razorpay dashboard, Account and Settings, Payment Capture, choose **Automatic Capture**. Razorpay's docs (found by search; the direct page fetch failed, so confirm in the dashboard) say this account setting applies to payments created through the Orders API, which is what `billing.ts` uses. Without it, a payment may stay authorised and the order is not marked paid. `createOrder` in `providers/razorpay.ts` sends `amount`, `currency` and `receipt` only, with no capture field. The older Node SDK wiki documents a `payment_capture` boolean that defaults to false, but Razorpay's current docs describe the dashboard setting instead, so no code change is claimed here. Confirm on a test order (order status, then `order.paid` delivery) before going live.
  - The handler is safe to repeat: it changes an order only from `CREATED` to `PAID`, so a redelivered `order.paid` changes nothing (`billing.ts`).

## 9. Secrets

Generate each value locally, use a different value per environment, and store it only in the GitHub environment secret (and in `apps/api/.dev.vars` for local use). From any terminal with Node 24:

```
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Use the output for `PASSWORD_PEPPER`, `PLAYER_HMAC_PEPPER` and `STAFF_PIN_PEPPER`.

For `ENCRYPTION_KEYS`, generate a base64 key the same way with `toString('base64')`, then write the JSON as in `apps/api/.dev.vars.example`: `{"current":1,"keys":{"1":"<base64 key>"}}`.

Consequences (from how the code uses each value):
- Changing `PASSWORD_PEPPER` invalidates existing admin passwords, because it is mixed into the hash.
- Changing `PLAYER_HMAC_PEPPER` changes the stored player identifiers (`env.ts`: it keys the player's Google subject).
- Changing `ENCRYPTION_KEYS` without keeping the old key in the ring makes the stored Sarvam and Razorpay keys unreadable. Customer emails are also stored encrypted with this ring (`email_encrypted_aes256` and `encryption_key_version` in `apps/api/src/db/schema.ts`), so losing the keys loses those emails. The ring format (`current` plus `keys`) is what the code parses. How rotation should be done is **not verified**.

Keep a copy of every value outside GitHub. Section 14 explains why.

## 10. Database steps per environment

Run from `apps/api`, against that environment's direct URL. PowerShell form:

```
$env:DATABASE_URL = '<direct URL>'
pnpm db:migrate
$env:SUPPORT_EMAIL = 'hello@bytefwd.tech'
pnpm db:seed
```

- **Before any production migration, take a backup** (section 15).
- `db:migrate` applies the migrations in `apps/api/migrations`. `deploy.yml` runs the same step on every deploy with `DATABASE_URL_DIRECT`.
- `db:seed` (`src/db/seed-cli.ts`, `src/db/seed.ts`) inserts the platform config row with the Launch Gate closed, and the `perfect-pour` game. It is safe to run again and it does not change rows that exist. `SUPPORT_EMAIL` becomes both the support email and the grievance email on first insert. The grievance name is `ByteFwd Support` (hard-coded in `seed.ts`). Later changes go through the platform config in the Super-Admin screen.
- **Admin account** (`src/admin/create-admin-cli.ts`):
  ```
  $env:DATABASE_URL = '<direct URL>'
  $env:PASSWORD_PEPPER = '<the same PASSWORD_PEPPER as this environment's Worker secret>'
  pnpm admin:create
  ```
  Type the email, password and repeat in the terminal; the input is hidden. Do not put the password on the command line. A different pepper makes the admin login fail, because the API checks passwords with its own pepper.

## 11. Local development and tests (Windows, PowerShell)

Use `$env:NAME = 'value'` before a command. Do not use the `VAR=value command` form. The `dev:db:*` scripts are Node scripts for that reason.

From `apps/api`:
```
Copy-Item .dev.vars.example .dev.vars
pnpm dev:db:up        # Postgres on 127.0.0.1:54329, in Docker
pnpm dev:db:migrate
pnpm dev:db:seed      # SUPPORT_EMAIL defaults to dev@example.com
pnpm dev:db:admin     # reads PASSWORD_PEPPER from .dev.vars
pnpm dev              # wrangler dev on port 8787
```
`.dev.vars` is git-ignored. Keep real values out of the committed example.

- `apps/player`: `pnpm dev` (port 5173).
- `apps/dashboard`: `pnpm dev` serves port 5174, pinned in `apps/dashboard/vite.config.ts`, because `DASHBOARD_ORIGIN` in `.dev.vars.example` expects it.
- Both front ends proxy `/v1` to port 8787 (their `vite.config.ts`).
- Mock mode (`DEV_MOCK_MODE=true`, the default in the example) sends no email and does not call Google. The sign-in page asks for an email. Mail that would be sent is listed at `GET /v1/dev/outbox`.
- Front-end build values: copy `apps/player/.env.example` or `apps/dashboard/.env.example` to `.env.local` if you need to override them.

Tests:
- `apps/api`: `pnpm test` (unit) and `pnpm test:db` (throwaway Postgres in Docker, through `tests/fullstack/with-db.mjs`).
- `tests/fullstack`: `pnpm install`, then `pnpm test:fullstack:headless`. It needs Docker and Edge (or `BROWSER_CHANNEL=chrome`). It reads `apps/api/.dev.vars.example` as its env file, so that file must keep working. The run uses mock mode and needs no real secrets.
- `tooling/deploy-secrets.test.mjs`: `node --test tooling/deploy-secrets.test.mjs`. It runs the secrets step of `deploy.yml` with a stubbed `pnpm`.

CI (`.github/workflows/ci.yml`, on pushes to a release branch and on pull requests; skipped when only Markdown or `docs/` changed). Two jobs, to keep billed minutes low:
- `web`: anti-slop gate; typecheck, lint, unit tests and audit for `packages/shared`, `apps/player` and `apps/dashboard`; player build and bundle budget.
- `api`: typecheck, lint, unit tests, audit and `pnpm test:db` for `apps/api`. The full-stack headless smoke (Chromium) also runs on pull requests, `release/qa` and `release/production`, but not on pushes to `release/dev`; run it locally before pushing risky changes.

## 12. Deploy (GitHub Actions)

1. In the GitHub repo, create environments `dev`, `qa` and `production`.
2. In each environment, add these **secrets**: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `DATABASE_URL_DIRECT`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `PASSWORD_PEPPER`, `ENCRYPTION_KEYS`, `PLAYER_HMAC_PEPPER`, `STAFF_PIN_PEPPER`.
   Optional: `RESEND_API_KEY`. If you set it, `RESEND_WEBHOOK_SECRET` is required too: the deploy stops without it.
   Not in GitHub: Sarvam and Razorpay keys (section 8).
3. In each environment, add these **variables** (Settings, Environments, the environment, Environment variables; not secrets):
   - `PLAYER_ORIGIN`: the player's public origin for that environment, for example `https://play-phirse.bytefwd.tech`.
   - `DASHBOARD_ORIGIN`: the dashboard's public origin for that environment.
   The deploy's build steps read them: `DASHBOARD_ORIGIN` becomes `VITE_DASHBOARD_ORIGIN` for the player build, and `PLAYER_ORIGIN` becomes `VITE_PLAYER_ORIGIN` for the dashboard build. The build stops if either is empty or contains `example.`. They must equal the same names in `apps/api/wrangler.jsonc` for that environment (section 3, step 6). The workflow does not compare them.
4. Run **Actions, Deploy, Run workflow** on the matching branch (`release/dev`, `release/qa` or `release/production`). It is manual only.
5. The workflow installs with frozen lockfiles, then:
   - refuses a deploy if `DEV_MOCK_MODE` appears in the API Wrangler dry run, or if the dry run shows `ORIGIN (...example.`. The dry-run line format was checked: a local `wrangler deploy --dry-run --env dev` prints `env.PLAYER_ORIGIN ("https://player-dev.example.invalid")`, which the grep matches. Hyperdrive ids are not checked.
   - runs migrations on `DATABASE_URL_DIRECT`,
   - deploys the API, sets the API secrets,
   - builds and deploys the player, then builds and deploys the dashboard.
   **Order matters.** The GitHub variable checks run in the build steps, which come after the migrations and the API deploy. A missing `PLAYER_ORIGIN` or `DASHBOARD_ORIGIN` variable therefore leaves a half-finished deploy: the database is migrated and the API is live, but the front ends are not. Set both variables in each environment before you run the workflow.
6. Seed and admin creation are not in the workflow. Run section 10 once per environment, after the first deploy.
7. For production, take a backup (section 15) before the run that will migrate.

Gaps in the pipeline, for the lead to decide (changes to `deploy.yml` are outside this doc):
- `deploy.yml` does not check that the GitHub variables match `wrangler.jsonc`.
- `deploy.yml` does not set `EMAIL_FROM`. The code default is correct for `send.bytefwd.tech` (section 7).
- `deploy.yml` does not pass `VITE_API_URL`. The apps then call `/v1` on their own origin, which is the intent (the Workers forward `/v1` to the API).

## 13. Variables and secrets reference

Source for each row: the code path shown. Local means `apps/api/.dev.vars`, `.env.local` or the shell. Dev, QA and Prod are the deployed values; `release/dev` deploys to the `dev` GitHub environment, so it needs the same secrets and variables as QA and production.

| Name | Read in | Local | Dev | QA | Prod | Secret |
| :-- | :-- | :-- | :-- | :-- | :-- | :-- |
| `PASSWORD_PEPPER` | `admin/routes.ts`, `owner/routes.ts`, `create-admin-cli.ts` | `.dev.vars` | GitHub secret | GitHub secret | GitHub secret | yes |
| `ENCRYPTION_KEYS` | `auth/routes.ts`, `campaigns/send.ts`, `billing.ts`, `admin/integrations-routes.ts` | `.dev.vars` | GitHub secret | GitHub secret | GitHub secret | yes |
| `PLAYER_HMAC_PEPPER` | `auth/routes.ts`, `play/routes.ts`, `privacy/routes.ts`, `campaigns/send.ts` | `.dev.vars` | GitHub secret | GitHub secret | GitHub secret | yes |
| `STAFF_PIN_PEPPER` | `owner/routes.ts`, `play/routes.ts` | `.dev.vars` | GitHub secret | GitHub secret | GitHub secret | yes |
| `GOOGLE_CLIENT_ID` | `auth/google.ts`, `auth/routes.ts`, `providers/google.ts` | `.dev.vars` (real Google only) | GitHub secret | GitHub secret | GitHub secret | yes |
| `GOOGLE_CLIENT_SECRET` | `providers/google.ts` | `.dev.vars` (real Google only) | GitHub secret | GitHub secret | GitHub secret | yes |
| `PLAYER_ORIGIN` | `auth/google.ts`, `campaigns/send.ts`, `privacy/routes.ts`, `origin-guard.ts` | `.dev.vars` | `wrangler.jsonc` var | `wrangler.jsonc` var | `wrangler.jsonc` var | no |
| `DASHBOARD_ORIGIN` | `owner/routes.ts`, `origin-guard.ts` | `.dev.vars` | `wrangler.jsonc` var | `wrangler.jsonc` var | `wrangler.jsonc` var | no |
| `ADMIN_ORIGIN` (optional) | `origin-guard.ts` | unset | unset | unset | `wrangler.jsonc` var | no |
| `PLAYER_ORIGIN` (GitHub variable) | `deploy.yml`, dashboard build step (passed as `VITE_PLAYER_ORIGIN`) | n/a | GitHub variable (same value as `wrangler.jsonc`) | GitHub variable | GitHub variable | no |
| `DASHBOARD_ORIGIN` (GitHub variable) | `deploy.yml`, player build step (passed as `VITE_DASHBOARD_ORIGIN`) | n/a | GitHub variable (same value as `wrangler.jsonc`) | GitHub variable | GitHub variable | no |
| `RESEND_API_KEY` | `providers/index.ts`, `providers/resend.ts` | `.dev.vars` (live only) | optional | optional | optional | yes |
| `RESEND_WEBHOOK_SECRET` | `webhooks/resend.ts` | `.dev.vars` (live only) | with the key | with the key | with the key | yes |
| `EMAIL_FROM` | `providers/resend.ts` | `.dev.vars` or unset (default) | unset (default) | unset (default) | unset (default) | no |
| `DEV_MOCK_MODE` | `providers/index.ts`, `app.ts` (`/v1/dev/outbox`) | `true` | must be absent | must be absent | must be absent | no |
| `DATABASE_URL` | `db/migrate.ts`, `db/seed-cli.ts`, `create-admin-cli.ts`, `db/test-db.ts` | shell (Neon direct URL) | n/a | shell | shell | yes |
| `DATABASE_URL_DIRECT` | `deploy.yml` (sets `DATABASE_URL` for migrations) | n/a | GitHub secret | GitHub secret | GitHub secret | yes |
| `SUPPORT_EMAIL` | `db/seed-cli.ts` (through `seed.ts`) | shell (default `dev@example.com`) | shell (`hello@bytefwd.tech`) | shell | shell | no |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | `deploy.yml` | n/a | GitHub secret | GitHub secret | GitHub secret | yes |
| `VITE_API_URL` | `apps/player/src/api.ts`, `request.ts`; `apps/dashboard/src/shared/*`, `partner/CafePhoto.tsx` | `.env.local` (empty = same origin) | not set by deploy.yml (same origin) | not set (same origin) | not set (same origin) | no |
| `VITE_DASHBOARD_ORIGIN` | `apps/player/src/voucher.ts` | `.env.local` (default `http://localhost:5174`) | from GitHub variable `DASHBOARD_ORIGIN` | from variable | from variable | no |
| `VITE_PLAYER_ORIGIN` | `apps/dashboard/src/partner/api.ts` | `.env.local` (default `http://localhost:5173`) | from GitHub variable `PLAYER_ORIGIN` | from variable | from variable | no |
| `BROWSER_CHANNEL` | `tests/fullstack/smoke.mjs` | optional, default `msedge` | n/a | n/a | n/a | no (CI sets `chromium`) |
| `DOCKER_HOST` | `tests/fullstack/with-db.mjs` | optional | n/a | n/a | n/a | no |

Bindings, not env vars (in Wrangler config): `HYPERDRIVE` (`index.ts`), `RATE_LIMITER` (Durable Object), `CAMPAIGN_QUEUE` (queue), `IMAGES` (R2), and the `API` service binding in the player and dashboard Workers.

Not env vars, entered in the Super-Admin screen: `SARVAM_API_KEY`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` (`packages/shared/src/admin-integrations.ts`).

Removed features with no remaining env names: phone, OTP, WhatsApp (Meta) and Turnstile. Nothing in the source reads them.

## 14. Keeping a copy of the secrets (password manager)

GitHub secrets cannot be read back. After you save one, you can only overwrite it. Keep a copy in a password manager, one vault entry per environment (dev, qa, production), holding:

- `PASSWORD_PEPPER`, `PLAYER_HMAC_PEPPER`, `STAFF_PIN_PEPPER`, `ENCRYPTION_KEYS` (the whole JSON ring, with its `current` value),
- the Neon direct connection strings (`DATABASE_URL_DIRECT`), the Cloudflare API token and account id,
- the Google client id and secret, the Resend API key and `RESEND_WEBHOOK_SECRET`,
- the Razorpay key id, key secret and webhook secret (copies of what the Super-Admin entered).

Why it matters:
- Losing `ENCRYPTION_KEYS` loses the stored Sarvam and Razorpay keys and the customer emails encrypted with the ring (section 9). The database cannot recover them.
- Losing `PASSWORD_PEPPER` breaks admin sign-in (section 10).
- Losing the other peppers changes what they protect (section 9).

Do not paste these values into chat, a file in the repo, or a ticket. The password manager is the only copy outside GitHub.

## 15. Database backup and restore (runbook)

Use this before every production migration, and before any change you cannot undo. The deploy workflow does not take a backup. This runbook is manual.

Facts used (Neon, context7 `/websites/neon`, "Creating a backup with pg_dump" and "Restoring a backup with pg_restore"):
- Use the **direct** connection string. In Neon's Connect dialog, deselect **Connection pooling**.
- Neon's connection string includes `sslmode=require&channel_binding=require`. Use it exactly as Neon gives it.
- `pg_dump -Fc` writes a custom-format archive; `pg_restore` reads it.

Steps (PowerShell, from any folder **outside** the repo, because the dump holds password hashes and encrypted keys):

1. Install the PostgreSQL client tools (`pg_dump`, `pg_restore`). The rule (PostgreSQL docs, app-pgdump Notes, context7 `/websites/postgresql`): pg_dump refuses to dump a server newer than its own major version, so use a pg_dump whose major version is the same as or newer than the Neon server's Postgres version (shown in the Neon console).
2. Dump the database:
   ```
   pg_dump -Fc -v -d "<production direct URL>" -f "<folder outside the repo>\phirse-production-YYYYMMDD-HHMM.bak"
   ```
3. Check that the archive reads:
   ```
   pg_restore --list "<folder outside the repo>\phirse-production-YYYYMMDD-HHMM.bak" > $null
   ```
   A zero exit code means the archive is readable. Keep the file until the migration is confirmed.
4. **Main restore path: a fresh, empty database.** Create a new Neon project, or a new empty database in the same project (Neon's restore page uses a new project). Do not use a branch of production: a branch starts as a copy of its parent, so the restore would hit existing objects. Restore into it:
   ```
   pg_restore -v --no-owner --no-acl -d "<new empty direct URL>" "<folder outside the repo>\phirse-production-YYYYMMDD-HHMM.bak"
   ```
   Then verify it: run `pnpm db:migrate` against it (it must report nothing new), and compare a few row counts with production (`select count(*)` on tables you choose).
5. **Switch the app to the restored copy** only after step 4 passes:
   - Create the Hyperdrive role on the new project (the `hyperdrive-user` role from section 2). `--no-acl` leaves out grants, so grant the role access again and confirm it can read.
   - Put the new direct string into the environment's `DATABASE_URL_DIRECT` GitHub secret (and back up the change, section 14).
   - Point Hyperdrive at it: `pnpm exec wrangler hyperdrive update <id> --connection-string="<new non-pooled URL>"` from `apps/api`. The `hyperdrive update` subcommand is inferred from the `create`/`update` flags in the Wrangler source (context7 `/cloudflare/workers-sdk`), not run here, so **not verified** as typed.
   - Check that the API responds with a read before reopening writes.
6. **Last resort, over production:** `pg_restore --clean --if-exists` drops and recreates only the objects in the dump. Objects a failed migration added after the dump survive, and they can block the drops or make a re-run migration fail. Use this only when step 5 is not possible, and only after a second backup of the broken state:
   ```
   pg_restore -v --clean --if-exists --no-owner --no-acl -d "<production direct URL>" "<dump file>"
   ```
   Neon's own point-in-time or instant restore may be an alternative (its availability on your plan is **not verified**).
7. Delete the dump file from disk when the migration is confirmed, or keep it in the password manager's secure file storage if the vault has one.

## 16. Not verified

- Resend free-plan limits.
- Cloudflare API token scopes.
- Whether `wrangler dev` needs a real Hyperdrive id when `localConnectionString` is set.
- Google: whether the consent screen asks for authorised domains, whether `openid email` needs verification, and whether `workers.dev` hosts pass Google's rules.
- The current DNS provider for `bytefwd.tech`, its records, and its DNSSEC state.
- Razorpay: dashboard labels for the webhook steps, and the Automatic Capture setting, which is described by Razorpay's docs found through search but not fetched directly (confirm on a test order, section 8).
- Neon: the Postgres major version of each project, and whether instant restore is on your plan.
- Cloudflare R2 pricing and the card requirement (taken from `docs/PROGRESS.md`, not re-checked).
