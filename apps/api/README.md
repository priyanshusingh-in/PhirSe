# apps/api

Unified API (`api.phirse.in`).

Cloudflare Workers with Hono, Drizzle ORM, Neon Postgres through Hyperdrive (`pg`, caching disabled), Durable Objects for rate limits, Cloudflare Queues.

So far: `/health`, `/v1/platform/status`, the Launch Gate, structured errors, the database schema, the Super-Admin routes, and the cafe owner (`/v1/owner`) and player (`/v1/play`) routes, including the public cafe list, and the privacy routes (`/v1/privacy`, open while the platform is closed). Run `pnpm install`, then `pnpm typecheck`, `pnpm lint` and `pnpm test`. Database tests need Docker: `pnpm test:db`. Migrations: `pnpm db:generate` (after editing `src/db/schema.ts`), `pnpm db:migrate`, `pnpm db:seed`. Tasks: `API-*` in [docs/PROGRESS.md](../../docs/PROGRESS.md). Spec: sections 5, 8.1 and 9.

## Run the API locally

Needs Docker and pnpm 12. Run every command below from `apps/api`, except step 1, which visits `packages/shared` and comes back.

1. Install dependencies. The API links to the shared package, so install that first, then the API:

   ```sh
   cd ../../packages/shared
   pnpm install
   cd ../../apps/api
   pnpm install
   ```

2. Start the dev database. It is a `postgres:16-alpine` container on `127.0.0.1:54329` with its data in a named volume, so it survives restarts:

   ```sh
   pnpm dev:db:up
   ```

3. Apply the migrations and seed the bootstrap rows (the platform starts closed; the support email is `dev@example.com`, or set `SUPPORT_EMAIL` first):

   ```sh
   pnpm dev:db:migrate
   pnpm dev:db:seed
   ```

4. Create the local env file (gitignored) from the example:

   ```sh
   node -e "require('node:fs').copyFileSync('.dev.vars.example', '.dev.vars')"
   ```

5. Start the Worker: `pnpm dev`. It serves `http://localhost:8787` (Wrangler prints the port if it differs). `pnpm dev` reads the database through the `localConnectionString` on the `HYPERDRIVE` binding in `wrangler.jsonc`; its `id` is a placeholder until INF-1 creates the real Hyperdrive config.

The example file also holds development values for `PHONE_HMAC_PEPPER`, `OTP_PEPPER`, `STAFF_PIN_PEPPER` and `DASHBOARD_ORIGIN` (the origin put in email links). If your `.dev.vars` predates them, copy those four lines over.

To start over from an empty database, run `pnpm dev:db:reset`. It removes the volume, starts the database again, migrates and seeds it.

Stop the Worker with Ctrl-C. `pnpm dev:db:down` stops the database but keeps its data; `pnpm dev:db:reset` wipes it.

If `pnpm dev:db:up` fails with `port is already allocated`, another program or container is using `127.0.0.1:54329`; stop it and run the command again.

## Create the Super-Admin (once)

One Super-Admin account is created from the command line. Nothing about the admin is stored in the repo or in any secret store.

For local development (needs steps 1 to 4 of "Run the API locally" done first, so `.dev.vars` exists):

```sh
pnpm dev:db:admin
```

You will be prompted for `Email:`, `Password:` and `Repeat password:`. The password is typed into the prompt and is never passed as an argument or kept in a file.

For any other database, set `DATABASE_URL` and `PASSWORD_PEPPER` in your shell and run:

```sh
pnpm admin:create
```

The pepper must be the same value the Worker uses, otherwise the admin cannot sign in. The password is typed into the prompt and never passed as an argument or kept in a file.

The script prints `Created admin <email> (<uuid>)` and nothing else. It never prints the password, the pepper or the hash.

A second run with the same email fails with a clear message and leaves no duplicate row.

## Sign in as Super-Admin locally

Complete "Run the API locally" first, then create the admin with `pnpm dev:db:admin` as above. Enrol an authenticator once; the secret and recovery codes are shown only in these responses.

1. Start enrolment and copy the returned `secret` into an authenticator app using its manual setup-key option:

   ```sh
   curl -i http://localhost:8787/v1/admin/auth/enrol/start \
     -H 'Content-Type: application/json' \
     -H 'CF-Connecting-IP: 203.0.113.7' \
     -d '{"email":"admin@example.com","password":"your-admin-password"}'
   ```

2. Enter the authenticator's current six-digit code to confirm. Save the ten returned recovery codes somewhere safe; each can be used once:

   ```sh
   curl -i http://localhost:8787/v1/admin/auth/enrol/confirm \
     -H 'Content-Type: application/json' \
     -H 'CF-Connecting-IP: 203.0.113.8' \
     -d '{"email":"admin@example.com","password":"your-admin-password","code":"123456"}'
   ```

   A successful confirmation sets the `phirse_admin` session cookie. Its local mock-mode cookie is `HttpOnly`, `SameSite=Strict`, and scoped to `/v1/admin`.

3. Later, sign in with the current authenticator code (or one unused recovery code):

   ```sh
   curl -i http://localhost:8787/v1/admin/auth/login \
     -H 'Content-Type: application/json' \
     -H 'CF-Connecting-IP: 203.0.113.9' \
     -d '{"email":"admin@example.com","password":"your-admin-password","code":"123456"}'
   ```

   The dashboard screens arrive with ADM-1. The login limiter allows **10 attempts per 15 minutes per email** and **20 attempts per 15 minutes per IP**; every attempt counts. When intentionally testing limits, send `-H 'CF-Connecting-IP: 203.0.113.10'` with a different final number for each test so earlier attempts from another test do not affect it.

## Super-Admin platform endpoints

All five need a valid admin session cookie (`phirse_admin`); without one they return `401 UNAUTHENTICATED`.

| Route | What it does |
| :-- | :-- |
| `GET /v1/admin/platform/config` | Reads the Launch Gate switch, both Coming Soon texts and the support email |
| `PATCH /v1/admin/platform/config` | Edits them (at least one field per request); every change is audited |
| `GET /v1/admin/pricing` | Lists the newest 50 pricing versions, newest first |
| `POST /v1/admin/pricing` | Records a new pricing version (rows are never edited); returns it with `201` |
| `GET /v1/admin/overview` | Readiness (pricing configured, which secret names exist) and KPI counts |

The one rule that matters: **going live needs a pricing version first.** `PATCH /v1/admin/platform/config` with `{"isPlatformLive":true}` is refused with `409 PRICING_NOT_CONFIGURED` while `platform_pricing` is empty, and a combined patch (switch plus text) is refused as a whole.

## Super-Admin integrations

All six need a valid admin session cookie (`phirse_admin`); without one they return `401 UNAUTHENTICATED`.

| Route | What it does |
| :-- | :-- |
| `GET /v1/admin/integrations/secrets` | Lists the six third-party secret names with `configured`, a masked hint and the update time |
| `PUT /v1/admin/integrations/secrets` | Saves one secret (`{ "keyName": "...", "value": "..." }`); replacing is the only change |
| `GET /v1/admin/integrations/sarvam` | Reads the Sarvam model, daily limit per cafe and on/off switch |
| `PATCH /v1/admin/integrations/sarvam` | Edits those settings; every change is audited |
| `POST /v1/admin/integrations/sarvam/test` | Decrypts the saved Sarvam key in memory and makes one small chat request; answers `{ "ok": true }` or `{ "ok": false, "reason": "..." }` |
| `POST /v1/admin/integrations/razorpay/test` | Reads one Razorpay order with the saved key ID and secret; same answer shape |

Three rules that matter:

- **Secrets are write-only.** No response ever returns a value; the hint is `••••` plus the last four characters for a value of 16 or more characters, and eight bullets for anything shorter. Values are stored encrypted with AES-256-GCM (the key version is stored alongside); changing a secret overwrites its row.
- **Replacing is the only change.** There is no delete route and no reveal option.
- **Sarvam cannot be enabled until `SARVAM_API_KEY` is saved.** `PATCH /v1/admin/integrations/sarvam` with `{"enabled":true}` is refused with `409 SECRET_NOT_CONFIGURED` when that secret is missing, and a combined patch is refused as a whole.

### Connection tests

The two `POST .../test` routes always answer `200` with a small result, even when the vendor refuses the key, so the dashboard can show the reason. A failure reason is exactly one of:

- `REJECTED_KEY`: the vendor refused the credentials (`401` or `403`).
- `VENDOR_LIMIT`: the vendor answered `429`.
- `UNREACHABLE`: the network failed, DNS failed or the 8-second timeout fired.
- `UNEXPECTED_RESPONSE`: any other status, invalid JSON, or a body we do not expect.

A missing secret is our own error: `409 SECRET_NOT_CONFIGURED` (Sarvam needs `SARVAM_API_KEY`; Razorpay needs both `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`). A secret that cannot be decrypted (wrong or missing key version in `ENCRYPTION_KEYS`) is a generic `500 INTERNAL_ERROR`. The vendor's own message is never returned, logged or audited; the audit row (`INTEGRATION_TESTED`) holds only the result. Each test costs a vendor call, so an admin may run **10 tests per 15 minutes** (both vendors together); the eleventh is `429 RATE_LIMITED` with `Retry-After`. Meta WhatsApp is not tested yet: its check needs a phone-number ID and an app ID that are not saved anywhere yet.

## Super-Admin game catalog

All three need a valid admin session cookie (`phirse_admin`); without one they return `401 UNAUTHENTICATED`.

| Route | What it does |
| :-- | :-- |
| `GET /v1/admin/games` | Lists the catalog, oldest first |
| `POST /v1/admin/games` | Registers a game (`{ "id": "...", "name": "..." }`, optional `description` and `defaultConfig`); returns it with `201` |
| `PATCH /v1/admin/games/:id` | Changes `name`, `description`, `isActive` and/or `defaultConfig` (at least one field) |

Three rules that matter:

- **New games start inactive.** A game is created with `isActive: false` at version 1 whatever the client says (the create body cannot send `isActive` at all); switch it on with a `PATCH` once its module exists in the player app.
- **Only a configuration change raises the version.** `version` goes up by exactly one when a `PATCH` actually changes `defaultConfig` (compared by value, key order ignored); changing the name, description or active switch alone never changes it, and a patch that changes nothing writes nothing.
- **There is no delete.** Deactivating a game is always allowed, even the last active one; nothing is ever removed. Every change is audited (`GAME_CREATED` / `GAME_UPDATED` with from/to changes); the configuration JSON itself is never written to the audit log.

## Billing, offers, photos and oversight

| Route | What it does |
| :-- | :-- |
| `GET /v1/owner/billing` | Wallet, plan, this month's login codes and the last 50 ledger lines |
| `POST /v1/owner/billing/topup`, `POST /v1/owner/billing/subscribe` | Opens a payment order; nothing is credited yet |
| `POST /v1/webhooks/razorpay` | Signed `order.paid` credits the wallet or extends the plan, once |
| `GET /v1/owner/analytics?days=1\|7\|30` | Funnel and audience counts |
| `GET /v1/owner/campaigns`, `POST /v1/owner/campaigns/estimate`, `POST /v1/owner/campaigns` | Lists, prices and sends offers; the cost is held from the wallet |
| `POST /v1/owner/campaigns/improve-copy` | Three drafts from the copy helper |
| `PUT /v1/owner/tenant/image`, `GET /v1/images/:id` | Cafe photo, at most 300 KB |
| `GET/POST /v1/webhooks/meta-whatsapp` | Address check; delivery reports, STOP and account notices |
| `GET /v1/admin/tenants`, `PATCH /v1/admin/tenants/:id` | Cafe list, suspend and activate |
| `GET /v1/admin/campaigns`, `POST /v1/admin/campaigns/:id/review` | Approval of network offers |
| `GET /v1/admin/compliance/summary`, `GET /v1/admin/compliance/logs`, `PATCH /v1/admin/compliance/otp-breaker` | Audit logs and login code limits |

In mock mode both webhooks accept the signature `mock`.

The Worker also needs, per environment: the queues `phirse-campaigns` and `phirse-campaigns-dlq`, the hourly cron in `wrangler.jsonc`, the R2 bucket `phirse-images`, and the `META_VERIFY_TOKEN` secret. Outside mock mode the Razorpay secrets and `META_APP_SECRET` are read from the Super-Admin integrations.
