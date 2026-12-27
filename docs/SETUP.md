# Setup: accounts, environments, deploy

Updated 2026-12-27 against the code and workflows in this repo. Each step names where its facts come from. Items under **Owner decision** need a choice before the step. Items under **Not verified** are not checked here. Wrangler config and deploy are in the repo; this file does not edit them.

One deployed environment: `production`, deployed from `release/production` (see `.github/workflows/deploy.yml`). There is no dev or QA copy in the cloud (owner, 2026-12-26, to stay inside the free tiers with one set of resources). Development and testing use throwaway Postgres in Docker and local servers (section 11). If something can only be tested in the cloud and it really matters, agree it with the owner, make the temporary resource or change, and delete or undo it right after the test. Take a backup (section 15) before any test that writes to the production database.

## 0. Owner decisions

1. **DNS for `bytefwd.tech`**: decided on 2026-12-26: move the whole zone to Cloudflare (section 6, option A).
2. **Player hostname**: `play-phirse.bytefwd.tech`. `phirse.bytefwd.tech` is the landing page, built and hosted from the ByteFwd repo.
3. **Dashboard hostnames**: cafe owners `dashboard-phirse.bytefwd.tech`, Super-Admin `admin-phirse.bytefwd.tech` (section 5). All three are set in the production block of `apps/api/wrangler.jsonc`.
4. **Resend sending subdomain**: `send.bytefwd.tech`, verified in Resend on 2026-12-26 (section 7). It matches the code default `EMAIL_FROM`.
5. **Google**: one OAuth client, used locally and in production (section 4).

Deploy checks: the first step of `deploy.yml` refuses a placeholder `PLAYER_ORIGIN` or `DASHBOARD_ORIGIN` in `apps/api/wrangler.jsonc` (checked by a dry run). The build steps refuse empty or placeholder GitHub variables, but only after migrations and the API deploy have run (section 12). Items 1, 4 and 5 are not checked by the workflow. Items 2 and 3 are in the config.

## 1. Prerequisites

- Node 24 (the version in `deploy.yml` and `ci.yml`).
- pnpm 12.8.1 (the version in `deploy.yml` and `ci.yml`, which the lockfiles were written with).
- Docker, for `pnpm dev:db:*`, `pnpm test:db` and `tests/fullstack`.
- Microsoft Edge for the headless smoke test on your machine, or set `BROWSER_CHANNEL=chrome`. CI uses its own Chromium (section 11).
- Accounts: Cloudflare (with R2 enabled, card on file, per `docs/PROGRESS.md`), Neon, Google Cloud, Resend, Razorpay, GitHub.
- Sarvam and Razorpay keys are entered in the Super-Admin screen, not in the environment (section 8).

## 2. Neon database (INF-2)

1. One Neon project, `phirse` (Singapore, Postgres 16), is production. It was migrated and seeded on 2026-12-26 and holds live data since the platform opened on 2026-12-27. Do not point tests at it.
2. Take its **direct** (non-pooled) connection string. It is `DATABASE_URL_DIRECT` in GitHub, and `DATABASE_URL` in your shell for the CLI steps. Neon's Connect dialog shows it when **Connection pooling** is deselected.
3. Hyperdrive uses a dedicated role that can read and write rows but not change the schema (`hyperdrive-user`, made on 2026-12-26). To make it again: `neon roles create --name hyperdrive-user --access read_write --database phirse --project-id <id>`. Without `--access`, the role joins `neon_superuser`. The scoped role covers the tables the database owner owns, now and later, so run migrations as the owner. In the Neon connection details, pick the role and **uncheck connection pooling**, as Cloudflare's Neon guide says. Use that string for Hyperdrive (section 3). The CLI prints the password when it creates the role; with a second role in the project, `neon connection-string` needs `--role-name`. This differs from the wording in the REL-1 brief ("Hyperdrive uses the URL"): the Cloudflare guide asks for the non-pooled string.
4. Keep connection strings in GitHub environment secrets and your shell only. Do not write them to a file.

Source: Cloudflare, "Connect Hyperdrive to a database" (Neon partial), https://developers.cloudflare.com/hyperdrive/ (context7 `/cloudflare/cloudflare-docs`). Direct string for `pg_dump`: Neon "Creating a backup with pg_dump" (context7 `/websites/neon`).

## 3. Cloudflare resources (INF-1)

Names from `apps/api/wrangler.jsonc`, `apps/player/wrangler.jsonc` and `apps/dashboard/wrangler.jsonc`:

| Env | API Worker | Player Worker | Dashboard Worker | Queues (campaigns, DLQ) | R2 bucket |
| :-- | :-- | :-- | :-- | :-- | :-- |
| production | `phirse-api` | `phirse-player` | `phirse-dashboard` | `phirse-campaigns-production`, `phirse-campaigns-dlq-production` | `phirse-images-production` |

**Done on 2026-12-26:** both queues, the bucket and the Hyperdrive config `phirse` (caching disabled, role `hyperdrive-user`) exist, and the `production` block of `apps/api/wrangler.jsonc` has its id. The first deploy ran the same day (section 12).

To make them again, from `apps/api`, after `pnpm install` and `pnpm exec wrangler login`:

1. Create the queues and the bucket:
   ```
   pnpm exec wrangler queues create phirse-campaigns-production
   pnpm exec wrangler queues create phirse-campaigns-dlq-production
   pnpm exec wrangler r2 bucket create phirse-images-production
   ```
2. Create the Hyperdrive config, with caching disabled and the Neon non-pooled string from section 2:
   ```
   pnpm exec wrangler hyperdrive create phirse --connection-string="<non-pooled URL>" --caching-disabled
   ```
   `--caching-disabled` is required here: Hyperdrive does not clear cached reads when the app writes, so cached reads can be stale (Cloudflare Hyperdrive docs, query caching). Copy the id Wrangler prints.
3. Put that id in the `production` block of `apps/api/wrangler.jsonc`. The top-level `hyperdrive` block (used by `pnpm dev`) keeps the `phirse-dev-placeholder` id and uses `localConnectionString`. Whether `wrangler dev` needs a real id when `localConnectionString` is set is **not verified**.
4. Durable Objects (`RATE_LIMITER`) and their `v1` migration are created by the first deploy from the config. Nothing to create by hand.
5. Workers are created by the first `wrangler deploy --env production` (section 12). The player and dashboard get their custom domains (step 6) and no `workers.dev` URL. The API has no route, so it keeps its `workers.dev` URL; the apps reach it through a service binding.
6. **Custom domains.** The `production` blocks of `apps/player/wrangler.jsonc` and `apps/dashboard/wrangler.jsonc` hold `routes` with `custom_domain: true` for the three app hosts. The `bytefwd.tech` zone must be active, in the same Cloudflare account, before the first deploy (section 6). Without the custom domain the origin guard rejects every write with a 403.
7. `PLAYER_ORIGIN` and `DASHBOARD_ORIGIN` in the `production` block of `apps/api/wrangler.jsonc` must be the exact origins the apps are served from (scheme, host and port). The API's origin guard answers 403 to every write from any other origin, so a wrong value blocks admin, owner and player writes, including sign-in.
   - If DNS stays where it is (section 6, option B), change them to the `workers.dev` URLs: `https://<worker name>.<your workers.dev subdomain>.workers.dev`.
   - The same origins go into the GitHub variables `PLAYER_ORIGIN` and `DASHBOARD_ORIGIN` (section 12). The workflow does not compare them with `wrangler.jsonc`, so keep them equal.

Sources: Cloudflare Hyperdrive docs (`--caching-disabled`), Workers `workers.dev` and `workers_dev` docs (context7 `/cloudflare/cloudflare-docs`, `/llmstxt/developers_cloudflare_workers_llms_txt`).

## 4. Google sign-in (OAuth client)

The app signs customers in with Google only. The code (`apps/api/src/auth/google.ts`) requests scope `openid email` and sends the browser to `https://accounts.google.com/o/oauth2/v2/auth`.

1. In Google Cloud, create a project and set the OAuth consent screen: user type External, app name PhirSe, a support email (users see it on the consent screen), scopes `openid` and `email`.
2. **Done on 2026-12-26:** the app is published (**In production**), so any Google account can sign in. Google's publish dialog asks for verification only with a logo, more than 10 domains, or sensitive or restricted scopes; the app has none of these, so upload no logo unless you want to go through verification. Branding: home page `https://phirse.bytefwd.tech`, privacy link `https://phirse.bytefwd.tech/privacy`, authorised domain `bytefwd.tech`. That privacy page covers only the waitlist; the link was changed to the app's on 2026-12-27 (section 12).
3. Create one OAuth client ID, application type **Web application**, with two authorised redirect URIs:
   - Production: `https://play-phirse.bytefwd.tech/v1/auth/google/callback`.
   - Local runs: `http://localhost:5173/v1/auth/google/callback`. Google exempts localhost from HTTPS.
   The URI must match exactly, including scheme and any trailing slash (Google's OAuth docs, "Redirect URI validation rules" and the `redirect_uri` parameter).
4. Put the client ID and secret into the GitHub environment secrets `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. For a local run with real Google, also put them in `apps/api/.dev.vars`. Mock mode does not call Google.

Both redirect URIs were added to the one client (it is named `PhirSe local` in Google Cloud). On the production host the sign-in start route redirects to Google with that redirect URI (checked 2026-12-26). A complete real sign-in worked on 2026-12-27.

## 5. Hostnames

Universal SSL (Cloudflare) covers the apex and first-level subdomains on a full-setup zone. It does **not** cover deeper hosts. Cloudflare docs: "Universal SSL covers your apex domain and first-level subdomains" and "`dev.docs.example.com` - No".

- **Production hosts:** player `play-phirse.bytefwd.tech`, cafe dashboard `dashboard-phirse.bytefwd.tech`, Super-Admin `admin-phirse.bytefwd.tech`. Each is one level under `bytefwd.tech`, so Universal SSL covers it. The last two serve the same dashboard Worker; `ADMIN_ORIGIN` makes the API accept Super-Admin writes only from the admin host. `phirse.bytefwd.tech` is the landing page, hosted outside this repo.
  - A host one level below `phirse`, such as `dashboard.phirse.bytefwd.tech`, is two levels below `bytefwd.tech`. **It is not covered by Universal SSL.** Covering it needs Total TLS or an advanced certificate (Cloudflare's Advanced Certificate Manager, a paid add-on).
- To attach a custom host to a Worker, Cloudflare needs an active zone (section 6). The player and dashboard configs already have the `routes` entries.

## 6. Domain `bytefwd.tech` and DNS (Cloudflare)

Facts, from the earlier REL-1 check against Cloudflare docs (context7 `/cloudflare/cloudflare-docs`). They were not re-checked in this pass.

- **Plans.** Full setup (Cloudflare as primary DNS) is the only setup on Free and Pro. CNAME (partial) setup needs Business or Enterprise. Subdomain setup (delegating `phirse.bytefwd.tech` to its own zone) needs Enterprise.
  So on Free you cannot keep the apex DNS elsewhere and delegate only a subdomain. "Delegate only a subdomain" is **not available** on the current plan.
- **Workers custom domains need an active Cloudflare zone.**
- **Adding the zone** scans and imports existing DNS records. The scan is not complete (custom DKIM names, for example, can be missed). Review the list and add any missing record before changing name servers.
- **Name servers.** At the registrar, remove the current authoritative name servers and add the two Cloudflare assigns, copied exactly. Registrars can take up to 24 hours. The zone becomes Active after that.
- **DNSSEC.** If DNSSEC is on at the current registrar, turn it off (remove the DS records) before changing name servers, or the domain can become unreachable. Re-enable it through Cloudflare afterwards.
- **Universal SSL** is issued after the zone is Active.
- **Always Use HTTPS** (SSL/TLS, Edge Certificates) must be on: the Workers do not redirect `http` themselves. It was off until 2026-12-27, and the three app hosts answered over plain `http`; after it was turned on they return `301` to `https`.
- **Web Analytics** must stay disabled: the privacy notice mentions no analytics, and Cloudflare had been adding its script to every page by itself. **Disabled on 2026-12-27:** Web analytics, add the site `bytefwd.tech`, then Manage site, Disable. The Speed settings page said Disabled while the script was still being added, so check the page source, not that switch.

**Done on 2026-12-26: option A.** The zone is Active on Cloudflare (Free) with name servers `maya.ns.cloudflare.com` and `peter.ns.cloudflare.com`. New DNS records for `bytefwd.tech`, including ones for other ByteFwd sites, are now added in Cloudflare, not in the .TECH panel.

- 15 records: apex `A`; six `CNAME` (`www`, `phirse`, the other ByteFwd sites, `rsend.send`, `send.send`); three Zoho `MX`; `TXT` for SPF, Zoho verification, `_dmarc`, `zmail._domainkey`, `resend._domainkey.send`. All are DNS only.
- The import scan found 10 of the 15. Compare with the old panel's own list, record type by record type.
- Checked after the switch: the records resolve, the five Vercel sites answer, and mail arrives in Zoho.
- To undo: at .TECH choose **Default Namify nameservers** (`get-tech.earth`, `.mars`, `.mercury`, `.venus`, each `.orderbox-dns.com`). The old records are still in that panel.
- DNSSEC stays off. Turning it on through Cloudflare is optional and not done.

The options as they were weighed:

*Option A: whole zone to Cloudflare.*
1. Before anything changes, copy every current record from the current DNS provider (the .TECH registrar panel). Include MX, SPF (TXT), DKIM, DMARC and any site records.
   - **The landing page and email are live on this zone.** Carry over the `phirse` CNAME to Vercel (set it to DNS only) and the Zoho MX records, or `phirse.bytefwd.tech` and email stop working. Carry over the four Resend records in section 7 too, or app email stops.
2. In Cloudflare: Onboard a domain, enter `bytefwd.tech`, choose the Free plan. Review the imported records against the copy from step 1 and add anything missing.
3. Check that the Resend records from section 7 are in the zone. They are DNS only, not proxied.
4. Turn off DNSSEC at the current registrar if it is on.
5. Replace the name servers at the registrar with the Cloudflare pair.
6. When the zone is Active, send a test email to yourself to check mail still arrives. Then re-enable DNSSEC through Cloudflare if wanted.

*Option B: DNS stays at the current provider.* No Worker custom domains on Free. The player and dashboard run on their `workers.dev` URLs, and the `-phirse.bytefwd.tech` app hosts are not served. Resend's records go at the current provider. This choice needs a decision on the site name first.

## 7. Resend (email)

Email is for owner email verification, password reset and campaign mail (offers and marketing go to email only). Customers sign in with Google and do not get login codes by email or phone.

1. **Done on 2026-12-26.** The sending domain `send.bytefwd.tech` is in Resend (free plan, region Tokyo) and verified. Open and click tracking are off.
2. These records are in the Cloudflare zone (section 6). Names are relative to `bytefwd.tech`. Keep them DNS only (Resend warns that proxying a CNAME blocks verification).

   | Type | Name | Value |
   | :-- | :-- | :-- |
   | TXT | `resend._domainkey.send` | the DKIM key shown in Resend, Domains |
   | CNAME | `rsend.send` | `rsend-apne1.forge.rmta.net` |
   | CNAME | `send.send` | `send.forge.rmta.net` |
   | TXT | `_dmarc` | `v=DMARC1; p=none;` |

3. `_dmarc` covers all of `bytefwd.tech`, including the Zoho mail. `p=none` only monitors and rejects nothing.
4. A different account or region gets different values. Copy what Resend lists.
5. **`EMAIL_FROM` must use the verified domain.** The code default is `PhirSe <hello@send.bytefwd.tech>` (`apps/api/src/providers/resend.ts`, `DEFAULT_EMAIL_FROM`). Every email also sets `Reply-To: hello@bytefwd.tech`, because `send.bytefwd.tech` receives no mail. If the sending subdomain is `send.bytefwd.tech`, you do not need to set `EMAIL_FROM`; `deploy.yml` does not set it. Set it only for a different subdomain, for example `PhirSe <noreply@<subdomain>.bytefwd.tech>`.
6. Create an API key in Resend with **Sending access**, limited to `send.bytefwd.tech`; the app only calls `POST /emails`. Put it in the GitHub environment secret `RESEND_API_KEY` and, for a live local run, in `apps/api/.dev.vars`. One key serves both; local runs in mock mode send nothing. The local key is made, and Resend accepted a test send to `delivered@resend.dev` with it (2026-12-26). The free-plan limits are **not verified**.
7. Webhook (**created on 2026-12-26**, secret in GitHub; the live route rejects unsigned posts, and no real event has been seen yet): in Resend, Webhooks, add an endpoint `https://<player origin>/v1/webhooks/resend`. Use the player origin: the player Worker forwards `/v1/*` to the API (`apps/player/worker/index.ts`), and that is the public path this plan uses. The API Worker also has its own `workers.dev` URL by default, which this doc does not use. Events: `email.complained` and `email.bounced`. The code acts only on complaints and permanent bounces (`apps/api/src/webhooks/resend.ts`). Copy the signing secret (starts with `whsec_`) into the GitHub environment secret `RESEND_WEBHOOK_SECRET`.
   Sources: Resend docs (context7 `/websites/resend`): webhook create endpoint, `email.complained`, `email.bounced`, signing secret `whsec_`, and the domain records.

## 8. Razorpay and Sarvam (not env vars)

Neither key is read from the environment. The Super-Admin enters them in the **AI and integrations** screen (`/admin/integrations` in the dashboard). They are stored encrypted with `ENCRYPTION_KEYS` in the `platform_secrets` table (`apps/api/src/admin/integrations.ts`).

- **Sarvam:** enter `SARVAM_API_KEY` on that screen. Choose the model there too. Use its test button to check the key.
- **Razorpay:** enter `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` on the same screen. Orders are created by `apps/api/src/billing.ts` through `apps/api/src/providers/razorpay.ts`, with these keys read from the database. Payments are not mock-only: outside mock mode the live path is connected.
  - After a payment, the payment window hands the dashboard a payment id and signature. It sends them to `POST /v1/owner/billing/verify`, which checks the signature with the key secret and extends the plan only if Razorpay reads the order as `paid`. Otherwise the webhook below finishes it.
  - Razorpay keys are read only from the Super-Admin screen. A local `.env` copy is not used by the code. Do not save test keys in the production screen: a test card would then buy a real plan month.
  - Razorpay dashboard, Webhooks: add `https://<player origin>/v1/webhooks/razorpay` (the route in `apps/api/src/app.ts`), with the secret equal to `RAZORPAY_WEBHOOK_SECRET`, and subscribe to the **`order.paid`** event. The code acts only on `order.paid` (`handlePaymentWebhook` in `billing.ts`): it marks the order paid, records any coupon use and extends the plan. Other events are checked for the signature and then ignored. Set up in live mode on 2026-12-27.
  - **Automatic capture (owner step, before live payments).** In the Razorpay dashboard, Account and Settings, Payment Capture, choose **Automatic Capture**. Razorpay's docs (found by search; the direct page fetch failed, so confirm in the dashboard) say this account setting applies to payments created through the Orders API, which is what `billing.ts` uses. Without it, a payment may stay authorised and the order is not marked paid. `createOrder` in `providers/razorpay.ts` sends `amount`, `currency` and `receipt` only, with no capture field. The older Node SDK wiki documents a `payment_capture` boolean that defaults to false, but Razorpay's current docs describe the dashboard setting instead, so no code change is claimed here. **Confirmed on 2026-12-27:** the screen (Account and Settings, Capture and refund settings) showed Automatic Capture already on, and a live payment reached `order.paid`: the webhook was accepted and the plan was extended.
  - The handler is safe to repeat: it changes an order only from `CREATED` to `PAID`, so a redelivered `order.paid` changes nothing (`billing.ts`).

## 9. Secrets

Generate fresh values for production and store them only in the GitHub environment secrets. Never reuse the values in `apps/api/.dev.vars.example`: they are public in this repo. From any terminal with Node 24:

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

## 10. Database steps for production

Run from `apps/api`, against the production direct URL. PowerShell form:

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
  $env:PASSWORD_PEPPER = '<the same PASSWORD_PEPPER as the production Worker secret>'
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
- `api`: typecheck, lint, unit tests, audit and `pnpm test:db` for `apps/api`. The full-stack headless smoke (Chromium) also runs on pull requests and `release/production`, but not on pushes to `release/dev`; run it locally before pushing risky changes. There is no staging site, so these tests are the check before production.

## 12. Deploy (GitHub Actions)

The first deploy ran on 2026-12-26. Its order (all steps are done):
1. The Cloudflare zone is Active and mail still arrives (section 6). Done on 2026-12-26.
2. The wording of the policy pages (`apps/dashboard/src/legal/LegalPages.tsx`) was approved on 2026-12-26.
3. The GitHub environment `production` exists (2026-12-26), limited to `release/production`, with both variables and all the secrets listed below, including `RESEND_API_KEY` and `RESEND_WEBHOOK_SECRET`.
4. Deployed with the platform closed. The admin account was created and signed in with an authenticator app on 2026-12-26.
5. The price was set to ₹499 in Super-Admin on 2026-12-27.
6. In Google Cloud, Branding, change the privacy link to `https://play-phirse.bytefwd.tech/privacy`. A new Google account cannot complete sign-in while the platform is closed (the callback in `apps/api/src/auth/routes.ts` lets only existing players in), so it ends on "Sign-in did not work". To check the client secret before launch, watch the API Worker's live log during a try: a refused code logs `google sign-in failed`. **Done on 2026-12-27:** the link is changed, and the callback ran with no such log line, so Google accepted the client ID, secret and redirect URI. A complete sign-in worked on 2026-12-27, after the platform was opened.
7. Only now give Razorpay the website address: its checks need the Pricing and policy pages to load. Checkout runs on the dashboard host, so submit that host. Razorpay asks for a test login, and owner login answers only while the platform is open: use a test cafe with its own password, and leave its city and address empty so that it stays out of the public directory. Keep the IP whitelist off, because Workers have no fixed outgoing address. **Done on 2026-12-27:** submitted after the platform was opened, and verified within minutes.

`CLOUDFLARE_API_TOKEN` is the account token `phirse-github-deploy`, with no expiry (owner, 2026-12-26): the **Edit Cloudflare Workers** template plus Workers `Admin` (creating a new Worker needs it), Queues Edit and Hyperdrive Read, on the one account; Workers Routes Write on `bytefwd.tech` only. It was enough for the first deploy, which created the Workers and custom domains. Revoke it in Cloudflare, Account API tokens, if it may have leaked.

1. In the GitHub repo, create the environment `production`.
2. In it, add these **secrets**: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `DATABASE_URL_DIRECT`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `PASSWORD_PEPPER`, `ENCRYPTION_KEYS`, `PLAYER_HMAC_PEPPER`, `STAFF_PIN_PEPPER`.
   Optional: `RESEND_API_KEY`. If you set it, `RESEND_WEBHOOK_SECRET` is required too: the deploy stops without it.
   Not in GitHub: Sarvam and Razorpay keys (section 8).
3. In it, add these **variables** (Settings, Environments, `production`, Environment variables; not secrets):
   - `PLAYER_ORIGIN`: the player's public origin, for example `https://play-phirse.bytefwd.tech`.
   - `DASHBOARD_ORIGIN`: the dashboard's public origin.
   The deploy's build steps read them: `DASHBOARD_ORIGIN` becomes `VITE_DASHBOARD_ORIGIN` for the player build, and `PLAYER_ORIGIN` becomes `VITE_PLAYER_ORIGIN` for the dashboard build. The build stops if either is empty or contains `example.`. They must equal the same names in `apps/api/wrangler.jsonc` (section 3, step 7). The workflow does not compare them.
4. Run **Actions, Deploy, Run workflow** on `release/production`. It is manual only.
5. The workflow installs with frozen lockfiles, then:
   - refuses a deploy if `DEV_MOCK_MODE` appears in the API Wrangler dry run, or if the dry run shows `ORIGIN (...example.`. The dry run prints each var as `env.PLAYER_ORIGIN ("<value>")`, which the grep reads. Hyperdrive ids are not checked.
   - runs migrations on `DATABASE_URL_DIRECT`,
   - deploys the API, sets the API secrets,
   - builds and deploys the player, then builds and deploys the dashboard.
   **Order matters.** The GitHub variable checks run in the build steps, which come after the migrations and the API deploy. A missing `PLAYER_ORIGIN` or `DASHBOARD_ORIGIN` variable therefore leaves a half-finished deploy: the database is migrated and the API is live, but the front ends are not. Set both variables before you run the workflow.
6. Seed and admin creation are not in the workflow. Run section 10 once, after the first deploy (done for this production on 2026-12-26).
7. Take a backup (section 15) before a run that will migrate. A new migration runs on real data the first time it leaves your machine.

Gaps in the pipeline, for the lead to decide (changes to `deploy.yml` are outside this doc):
- `deploy.yml` does not check that the GitHub variables match `wrangler.jsonc`.
- `deploy.yml` does not set `EMAIL_FROM`. The code default is correct for `send.bytefwd.tech` (section 7).
- `deploy.yml` does not pass `VITE_API_URL`. The apps then call `/v1` on their own origin, which is the intent (the Workers forward `/v1` to the API).

## 13. Variables and secrets reference

Source for each row: the code path shown. Local means `apps/api/.dev.vars`, `.env.local` or the shell. Prod is the deployed value.

| Name | Read in | Local | Prod | Secret |
| :-- | :-- | :-- | :-- | :-- |
| `PASSWORD_PEPPER` | `admin/routes.ts`, `owner/routes.ts`, `create-admin-cli.ts` | `.dev.vars` | GitHub secret | yes |
| `ENCRYPTION_KEYS` | `auth/routes.ts`, `campaigns/send.ts`, `billing.ts`, `admin/integrations-routes.ts` | `.dev.vars` | GitHub secret | yes |
| `PLAYER_HMAC_PEPPER` | `auth/routes.ts`, `play/routes.ts`, `privacy/routes.ts`, `campaigns/send.ts` | `.dev.vars` | GitHub secret | yes |
| `STAFF_PIN_PEPPER` | `owner/routes.ts`, `play/routes.ts` | `.dev.vars` | GitHub secret | yes |
| `GOOGLE_CLIENT_ID` | `auth/google.ts`, `auth/routes.ts`, `providers/google.ts` | `.dev.vars` (real Google only) | GitHub secret | yes |
| `GOOGLE_CLIENT_SECRET` | `providers/google.ts` | `.dev.vars` (real Google only) | GitHub secret | yes |
| `PLAYER_ORIGIN` | `auth/google.ts`, `campaigns/send.ts`, `privacy/routes.ts`, `origin-guard.ts` | `.dev.vars` | `wrangler.jsonc` var | no |
| `DASHBOARD_ORIGIN` | `owner/routes.ts`, `origin-guard.ts` | `.dev.vars` | `wrangler.jsonc` var | no |
| `ADMIN_ORIGIN` (optional) | `origin-guard.ts` | unset | `wrangler.jsonc` var | no |
| `PLAYER_ORIGIN` (GitHub variable) | `deploy.yml`, dashboard build step (passed as `VITE_PLAYER_ORIGIN`) | n/a | GitHub variable (same value as `wrangler.jsonc`) | no |
| `DASHBOARD_ORIGIN` (GitHub variable) | `deploy.yml`, player build step (passed as `VITE_DASHBOARD_ORIGIN`) | n/a | GitHub variable (same value as `wrangler.jsonc`) | no |
| `RESEND_API_KEY` | `providers/index.ts`, `providers/resend.ts` | `.dev.vars` (live only) | optional | yes |
| `RESEND_WEBHOOK_SECRET` | `webhooks/resend.ts` | `.dev.vars` (live only) | with the key | yes |
| `EMAIL_FROM` | `providers/resend.ts` | `.dev.vars` or unset (default) | unset (default) | no |
| `DEV_MOCK_MODE` | `providers/index.ts`, `app.ts` (`/v1/dev/outbox`) | `true` | must be absent | no |
| `DATABASE_URL` | `db/migrate.ts`, `db/seed-cli.ts`, `create-admin-cli.ts`, `db/test-db.ts` | shell (Neon direct URL) | shell | yes |
| `DATABASE_URL_DIRECT` | `deploy.yml` (sets `DATABASE_URL` for migrations) | n/a | GitHub secret | yes |
| `SUPPORT_EMAIL` | `db/seed-cli.ts` (through `seed.ts`) | shell (default `dev@example.com`) | shell (`hello@bytefwd.tech`) | no |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | `deploy.yml` | n/a | GitHub secret | yes |
| `VITE_API_URL` | `apps/player/src/api.ts`, `request.ts`; `apps/dashboard/src/shared/*`, `partner/CafePhoto.tsx` | `.env.local` (empty = same origin) | not set (same origin) | no |
| `VITE_DASHBOARD_ORIGIN` | `apps/player/src/voucher.ts` | `.env.local` (default `http://localhost:5174`) | from variable | no |
| `VITE_PLAYER_ORIGIN` | `apps/dashboard/src/partner/api.ts` | `.env.local` (default `http://localhost:5173`) | from variable | no |
| `BROWSER_CHANNEL` | `tests/fullstack/smoke.mjs` | optional, default `msedge` | n/a | no (CI sets `chromium`) |
| `DOCKER_HOST` | `tests/fullstack/with-db.mjs` | optional | n/a | no |

Bindings, not env vars (in Wrangler config): `HYPERDRIVE` (`index.ts`), `RATE_LIMITER` (Durable Object), `CAMPAIGN_QUEUE` (queue), `IMAGES` (R2), and the `API` service binding in the player and dashboard Workers.

Not env vars, entered in the Super-Admin screen: `SARVAM_API_KEY`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` (`packages/shared/src/admin-integrations.ts`).

Removed features with no remaining env names: phone, OTP, WhatsApp (Meta) and Turnstile. Nothing in the source reads them.

## 14. Keeping a copy of the secrets (password manager)

GitHub secrets cannot be read back. After you save one, you can only overwrite it. Keep a copy in a password manager, one vault entry for production, holding:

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
   - Put the new direct string into the `DATABASE_URL_DIRECT` GitHub secret (and back up the change, section 14).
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
- Whether `wrangler dev` needs a real Hyperdrive id when `localConnectionString` is set.
- Neon: whether instant restore is on your plan.
- Cloudflare R2 pricing and the card requirement (taken from `docs/PROGRESS.md`, not re-checked).
