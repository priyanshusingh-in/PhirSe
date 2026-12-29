# apps/api

Unified API, served at `/v1` on each app host.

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

5. Start the Worker: `pnpm dev`. It serves `http://localhost:8787` (Wrangler prints the port if it differs). `pnpm dev` reads the database through the `localConnectionString` on the `HYPERDRIVE` binding in `wrangler.jsonc`; the top-level `id` is a placeholder (the `production` environment has the real Hyperdrive id).

The example file also holds development values for `PLAYER_HMAC_PEPPER`, `STAFF_PIN_PEPPER`, `DASHBOARD_ORIGIN`, `PLAYER_ORIGIN` and the Google client values. If your `.dev.vars` predates them, copy those lines over.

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

A missing secret is our own error: `409 SECRET_NOT_CONFIGURED` (Sarvam needs `SARVAM_API_KEY`; Razorpay needs both `RAZORPAY_KEY_ID` and `RAZORPAY_KEY_SECRET`). A secret that cannot be decrypted (wrong or missing key version in `ENCRYPTION_KEYS`) is a generic `500 INTERNAL_ERROR`. The vendor's own message is never returned, logged or audited; the audit row (`INTEGRATION_TESTED`) holds only the result. Each test costs a vendor call, so an admin may run **10 tests per 15 minutes** (both vendors together); the eleventh is `429 RATE_LIMITED` with `Retry-After`.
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

## Plan, coupons, offers, photos and oversight

There is one monthly plan. Its price is `planPaise` (0 is a free plan) and the Super-Admin sets it under `POST /v1/admin/pricing`. There are no wallets, top-ups, tiers or per-message charges.

| Route | What it does |
| :-- | :-- |
| `GET /v1/owner/billing` | Plan state, paid-until date and the plan price |
| `POST /v1/owner/billing/quote` | Price with an optional `couponCode`, and how it would be paid; reserves nothing |
| `POST /v1/owner/billing/subscribe` | Pays or extends the plan (`expectedFinalPaise` must match the quote, else `409 CONFLICT`); a free claim extends it at once |
| `POST /v1/webhooks/razorpay` | Signed `order.paid` extends the plan, once |
| `GET /v1/admin/coupons`, `POST /v1/admin/coupons`, `PATCH /v1/admin/coupons/:id` | Coupon list with used and reserved counts, create, and switch off (`{ "isActive": false }`); every change is audited |
| `GET /v1/owner/analytics?days=1\|7\|30` | Funnel and audience counts |
| `GET /v1/owner/campaigns`, `POST /v1/owner/campaigns/estimate`, `POST /v1/owner/campaigns` | Lists, estimates and sends offers by email; the estimate gives `sendNowCount` and `waitingCount` |
| `POST /v1/owner/campaigns/improve-copy` | Three drafts from the copy helper |
| `POST /v1/owner/campaigns/translate` | The offer text in another Indian language (Sarvam Mayura); same switch, key and daily limit as the copy helper |
| `PUT /v1/owner/tenant/image`, `GET /v1/images/:id` | Cafe photo, at most 300 KB |
| `GET /v1/auth/google/start`, `GET /v1/auth/google/callback`, `GET /v1/auth/session`, `POST /v1/auth/logout` | Google sign-in, session status and sign-out |
| `GET /v1/admin/tenants`, `PATCH /v1/admin/tenants/:id` | Cafe list, suspend and activate |
| `GET /v1/admin/campaigns`, `POST /v1/admin/campaigns/:id/review` | Approval of network offers; the preview shows the saved values that will be sent |
| `GET /v1/admin/compliance/summary`, `GET /v1/admin/compliance/logs` | Counts and audit logs |

Coupons: the code is case-insensitive and stored in upper case, gives 1 to 100 percent off, needs an expiry date and a total use limit, and each cafe may use it once. An unpaid order with a coupon holds one use until it is paid, and nothing expires that hold (Razorpay cannot cancel an order), so an abandoned order keeps its use. A cafe has at most one open coupon order: the same price reuses it, and another price is refused, and support settles that order (no screen lists or pays an old order yet). Switching a coupon off or ordering without it does not release an open order. A free month (final price 0) can be claimed only when the plan has 7 days left or fewer. A final price from 1 to 99 paise cannot be paid through Razorpay, so it is treated as free: the same 7-day rule applies, and otherwise it is refused. Unknown, expired, not-yet-started, switched-off and used-up coupons all answer `400 VALIDATION_ERROR` with one generic message, so a code's status is not revealed. Only a cafe's own earlier use and its own open order get their own messages.

Email offers go through Resend (`POST https://api.resend.com/emails`). Each recipient gets an `Idempotency-Key`. Rules that matter:

- **Offers are email only and free to the cafe.** Each email ends with a stop link and carries `List-Unsubscribe` and `List-Unsubscribe-Post` headers.
- **Replies go to support.** Every email sets `Reply-To: hello@bytefwd.tech`. A reply asking to stop offers is not acted on automatically.
- **Daily cap.** Offers use at most 80 sends in any rolling 24 hours across the platform. Owner mail (verify and reset) has its own budget of 20 in any rolling 24 hours, so the two together stay within the free Resend allowance of 100 a day; the 21st owner email is refused with `429 RATE_LIMITED` and a message that says to try tomorrow. Recipients over the cap wait as `QUEUED`; the hourly sweep sends them over the next days. The estimate shows how many go now.
- **Stop routes.** `POST /v1/privacy/unsubscribe/:token` is the one-click stop used by mail clients. `POST /v1/privacy/opt-out` takes a token in the body. `GET /v1/privacy/unsubscribe/:token` stops nothing: it redirects to the privacy page, which asks the player to confirm.
- **Bounce and complaint webhook.** `POST /v1/webhooks/resend` checks the Svix signature with `RESEND_WEBHOOK_SECRET` (five-minute tolerance, HMAC-SHA256, no SDK). A complaint or a permanent bounce stops that player's offers. No payload is stored.
- **No key, no offers.** Outside mock mode, creating an offer or approving a network offer is refused with `409 SECRET_NOT_CONFIGURED` until `RESEND_API_KEY` is set.

In mock mode the webhooks accept the signature `mock`, and emails go to the dev outbox (`GET /v1/dev/outbox`).

The deployed Worker also needs: the queues `phirse-campaigns-production` and `phirse-campaigns-dlq-production`, the hourly cron in `wrangler.jsonc`, the R2 bucket `phirse-images-production`, and the secrets `PLAYER_HMAC_PEPPER`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `RESEND_API_KEY` with `RESEND_WEBHOOK_SECRET` (the deploy stops when the key is set without the webhook secret). Plain vars, not secrets, set in the `production` block of `wrangler.jsonc` ( the origin guard answers 403 to writes from any other origin, so they must be the exact origins): `PLAYER_ORIGIN` (the player app's origin; the Worker serves `/v1` under it, so the Google callback and the one-click stop link are `PLAYER_ORIGIN/v1/...`), `DASHBOARD_ORIGIN` and `EMAIL_FROM` (optional, defaults to `PhirSe <hello@send.bytefwd.tech>`). Outside mock mode the Razorpay and Sarvam secrets are read from the Super-Admin integrations.
