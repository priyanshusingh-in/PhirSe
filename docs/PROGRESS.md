# PhirSe Progress Tracker

Spec: [phirse_claude_code_implementation_plan.md](phirse_claude_code_implementation_plan.md) (section numbers below refer to it).

**Status:** `[ ]` not started, `[~]` in progress, `[x]` done, `[!]` blocked.

**Rules**

- Each task touches one codebase, so tasks without a shared dependency can run in parallel.
- Mark a task `[x]` only when it is verified (typecheck and tests pass, where they exist).
- Before starting a task, answer any [open question](#open-questions) that lists it.
- Read [LESSONS_LEARNED.md](LESSONS_LEARNED.md) before writing code.
- Briefs for planned tasks are in [TASKS.md](TASKS.md).

## Phase one changes (owner, 2026-12-25)

These replace what the spec and the older rows below say about phone OTP, WhatsApp, Turnstile, the wallet and the Pro tier.

- Customers sign in only with "Continue with Google". No phone number, no codes. Owners and admins keep their login.
- Offers go by email through Resend (free plan: 100 a day, shared with owner mail). Brevo was considered and not used.
- One monthly plan. Super-Admin sets the price (free allowed) and manages coupon codes.
- Price: ₹499 a month, set in Super-Admin. Cafes pay online through Razorpay.
- Refunds (owner, 2026-12-26): a paid month is not refunded; double or wrong charges are refunded in full, by hand in the Razorpay dashboard.
- Public contact is email only, `hello@bytefwd.tech`.
- The `bytefwd.tech` DNS zone moves to Cloudflare for the app hosts (owner, 2026-12-26).
- Account deletion has a 30-day cooldown; signing in during it offers to restore.
- One deployed environment, production, with one set of cloud resources, one Resend domain and key, and one Google client (owner, 2026-12-26). Testing runs on throwaway Docker databases and local servers; a cloud test is allowed only when really needed, and is deleted or undone right after. This replaces the dev, QA and production setup in older rows.
- Each cafe decides its reward and how many days a voucher stays valid (owner, 2026-12-26). This replaces the same-day rule in Q7. Built: 1 to 30 days per game, default 1 (only the day it is won).
- Privacy contact: ByteFwd Support, hello@bytefwd.tech. Hosts (2026-12-26): landing page `phirse.bytefwd.tech` (built in the ByteFwd repo, live since 2026-12-26; its waitlist is in ByteFwd's database and nobody is emailed automatically), player `play-phirse.bytefwd.tech`, cafe dashboard `dashboard-phirse.bytefwd.tech`, Super-Admin `admin-phirse.bytefwd.tech`.

- Owner decisions (2026-12-27):
  - QA-8 needs no real hardware: check in Chromium and WebKit in a throwaway container. Real Google sign-in and camera scanning stay untested.
  - The Hindi texts are accepted without a Hindi-speaking review. This replaces the reviewer notes below.
  - Perfect Pour win scores stay at 70, 80 and 88.
  - The retry mascot (AST-04) stays; the owner generates the art.

| St | ID | Task | Area |
| :-- | :-- | :-- | :-- |
| [x] | P1-1 | Google sign-in replaces phone OTP | api, player, shared |
| [x] | P1-2 | Account deletion cooldown and purge | api, player |
| [x] | P1-3 | One monthly plan and coupons | api, dashboard, shared |
| [x] | P1-4 | Email offers, Resend adapter, unsubscribe and bounce webhook | api, dashboard |
| [x] | P1-5 | Policy pages for cafes (About, Contact, Pricing, Terms, Refunds, Privacy). Wording approved by the owner (2026-12-26) | dashboard, api |
| [x] | P1-6 | Link preview picture for both apps (one picture for every cafe link) | player, dashboard |
| [ ] | P1-7 | UPI AutoPay for the monthly plan, with cancel. Starts after Razorpay approves the account and enables it | api, dashboard |
| [x] | P1-8 | Billing screen for a paid cafe: the Renew form and pay button should not show the same way as for an unpaid one (owner feedback, 2026-12-27). Paying early adds a month after the paid date, so nothing is lost today. The form shows in the last 7 days, in grace and when lapsed; otherwise only a quiet "Pay early" button (owner, 2026-12-27) | dashboard |
| [ ] | P1-9 | UI and UX pass on the dashboard and the game, and more games (owner, 2026-12-27). Player side done 2026-12-27 (redesign, local flavour, journey fixes). Game and player screens are A-016 and A-017 in [TASKS.md](TASKS.md), designed in [GAME_DESIGN.md](GAME_DESIGN.md): the brand's drawn art, no Godot, no 3D renders (owner, 2026-12-27). The dashboard pass comes after the current batch (owner, 2026-12-27); it has no brief yet. More games are not planned | dashboard, player |
| [~] | P1-10 | One billing request returned 500 once in a full-stack run (noted 2026-12-25). No cause found in the billing code (2026-12-27); any unexpected error already logs its route and stack, so read the logs if it happens again | api |
| [ ] | P1-11 | Make the partner side effortless: fewer steps from sign-up to first win (checklist items that lead to their page, games and PIN set up in one pass, redeem screen ready for the next voucher), with no security check removed (owner, 2026-12-27). Do with the dashboard UI pass. The player side and counter-scan cuts shipped with the player redesign | dashboard |
| [ ] | P1-12 | A native speaker checks the local flavour lines in Tamil, Telugu, Kannada, Malayalam, Marathi, Bengali, Gujarati and Punjabi (`packages/shared/src/flavour.ts`) | shared |
| [ ] | P2-1 | Speak an offer instead of typing it (Sarvam Saaras), feeding the existing Improve copy drafts | api, dashboard |
| [x] | P2-2 | Offers in more Indian languages (Mayura / Sarvam Translate); the owner reviews the text before sending. Built 2026-12-29; not yet tried against the live Sarvam API | api, dashboard |
| [ ] | P2-3 | Spoken local flavour lines in the game (Sarvam Bulbul), made ahead of time so the player app stays within its size budget | player |
| [ ] | P2-4 | Suggest rewards from a menu photo (Sarvam Document AI) | api, dashboard |
| [ ] | P2-5 | Posters and social captions for partners from one offer | dashboard, api |

Open after this batch: The art is in `packages/shared/assets/brand` (2026-12-26). The install icons are in both apps, and the win share card and both Coming Soon screens show the mascot; the install prompt has not been tried on a phone (QA-8). DES-6 still lacks the near-miss retry mascot (AST-04). Shared app links show a preview picture without the waitlist button (2026-12-26); it is not yet checked in a real chat app. The deploy workflow first ran on 2026-12-26; the platform was opened on 2026-12-27. QA-3 lacks the multi-game flow, because only one game exists. The full-stack smoke passed its layout checks on the main screens at four widths (2026-12-26, CI run 51945378135). It uses mock Google sign-in and mock email, plays with the Space key and does not scan with a camera. The cafe directory has English text only. QA-6 ended at 8 of 10 after 4 rounds. QA-7 ended at an estimated 8.6 (target 9) and ran past the 4-round limit. QA-4 is done: CI passed on GitHub on 2026-12-25.

Known issues to fix later: CI no longer runs the browser smoke on `release/dev` pushes (it runs on the pull request to `release/production`); one billing request returned 500 once in a full-stack run, cause unknown.

Released to production on 2026-12-27: the player screen redesign, local flavour, the player terms page, counter scan redeeming at once and the renew form change. Not yet checked on a real phone: a full round with real Google sign-in and redeeming by camera. The owner has yet to read the player terms (`apps/player/src/terms.ts`).

Direction (owner, 2026-12-27): PhirSe is a way for businesses to get more repeat customers; the game is one means. P2-1 to P2-5 are the next candidates; P2-2 is built. Check each Sarvam API against its current docs before building.

## 0. Foundation

| St | ID | Task | Area | Needs | Spec |
| :-- | :-- | :-- | :-- | :-- | :-- |
| [x] | FND-1 | Private GitHub repo `priyanshusingh-in/PhirSe` created | repo | | |
| [x] | FND-2 | Folder layout, root README, `.gitignore` | repo | FND-1 | 4 |
| [x] | FND-3 | Progress tracker and lessons-learned file | docs | | 2.4, 11 |
| [x] | FND-4 | Spec updated for independent apps, Cloudflare, environments | docs | | 4 |
| [x] | FND-5 | First commit; push `release/dev`, `release/qa`, `release/production`; set default branch (`release/qa` was never used and was deleted on 2026-12-26) | repo | FND-2..4 | |
| [x] | FND-6 | Branch rules and promotion flow | repo | FND-5, Q10 | |

## 1. Design system and brand (sign-off gate before any screen)

| St | ID | Task | Area | Needs | Spec |
| :-- | :-- | :-- | :-- | :-- | :-- |
| [x] | DES-1 | Set up anti-slop skills and scanner | tooling | | 6.1 |
| [x] | DES-2 | `DESIGN.md` with tokens and type | design | | 6.2, 6.4 |
| [x] | DES-3 | `docs/styleguide.html` including Coming Soon state | design | DES-2 | 6.2 |
| [x] | DES-4 | **User sign-off** on design system | design | DES-3 | 6.2 |
| [x] | DES-5 | AST-01 brand mark (user generates, review in chat) | assets | DES-4 | 7 |
| [~] | DES-6 | AST-02 to AST-04 mascot states | assets | DES-5 | 7 |
| [x] | DES-7 | AST-05 PWA icons and AST-06 OpenGraph card | assets | DES-5 | 7 |

DES-1: the `avoid-ai-design` scanner is vendored in [tooling/anti-slop](../tooling/anti-slop/); `frontend-design` was used as written guidance; `impeccable` is not installed (spec 6.1 allows either). The edit-time hook is set up in `.claude/settings.json` (it runs `tooling/anti-slop/hook.mjs` after edits to UI files under `apps/` and to the styleguide; exit 2 shows findings). The CI gate is QA-4.

DES-2 and DES-3: [DESIGN.md](../DESIGN.md) and [styleguide.html](styleguide.html) were approved as is (DES-4, 2026-12-06).

## 2. Shared contracts

SHR-1 and SHR-2: `packages/shared` ships TypeScript source (no build step). Apps depend on it as `link:../../packages/shared`, because pnpm copies a `file:` dependency and later changes would not reach the app until a reinstall (tested 2026-12-06). The error codes were later written ahead with the other contracts (see below). The status contract carries both Coming Soon texts, as Q8 requires.

SHR-3 to SHR-6 (2026-12-25): state unions, request and response schemas, error codes, Perfect Pour rules, `GameModule`, consent and privacy texts and campaign templates, written before the routes and screens that use them. An API or screen task may change a schema it finds wrong. The player union holds only the screens that exist; PLY-3 onwards adds states. Choices to confirm, where the spec gives no number or wording: Perfect Pour win scores 70 (easy), 80 (normal) and 88 (hard), not yet tried by a person; OTP daily breaker defaults of 5,000 for the platform and 500 per cafe; 50 rewards a day per game by default; wallet top-ups of 100 to 1,00,000 rupees; a `SOLD_OUT` result when the day's rewards run out during a round. The Hindi consent, privacy and campaign texts need a Hindi-speaking reviewer, and the two campaign templates must be registered with Meta word for word.

API-17 and API-18 bound what a single player can win with a per-player daily win limit and a cafe daily reward cap, checked in the same transaction that issues the voucher.

Migration `0004_features.sql` (2026-12-25) adds owner and player sessions, payment orders, Meta alerts, the Grievance Officer and OTP limit columns, indexes and a CHECK on redeemed vouchers. Production was migrated on 2026-12-26. The Grievance Officer name and email can be stored through the admin config API and are entered on the admin Launch gate tab.

| St | ID | Task | Area | Needs | Spec |
| :-- | :-- | :-- | :-- | :-- | :-- |
| [x] | SHR-1 | Package scaffold, strict TypeScript, lint | shared | | 4 |
| [x] | SHR-2 | Error codes and platform status contract | shared | SHR-1 | 8.1 |
| [x] | SHR-3 | State machine unions (player, voucher, session, campaign) | shared | SHR-1 | 2.1 |
| [x] | SHR-4 | Zod request and response schemas | shared | SHR-1 | 9.3 |
| [x] | SHR-5 | `GameModule` interface and game config schemas | shared | SHR-1 | 4, 8.4 |
| [x] | SHR-6 | DPDP consent texts, English and Hindi, versioned | shared | SHR-1 | 5.1 |

## 3. Platform infrastructure

| St | ID | Task | Area | Needs | Spec |
| :-- | :-- | :-- | :-- | :-- | :-- |
| [x] | INF-1 | Cloudflare account; production Workers, Hyperdrive (caching disabled), Durable Objects, Queues. Queues, image bucket and Hyperdrive made 2026-12-26; Workers and Durable Objects made by the first deploy the same day | infra | | 4.1 |
| [x] | INF-2 | One Neon project, `phirse` (Singapore, Postgres 16), migrated and seeded 2026-12-26 | infra | | 4.1 |
| [x] | INF-3 | Production secrets (password, PIN and player peppers, encryption keys, DB URL) | infra | INF-1, INF-2 | 5.2 |
| [x] | INF-4 | Deploy pipeline per app, from `release/production` | infra | INF-1, FND-5 | 4.1 |
| [x] | INF-5 | Production domains and hostnames | infra | INF-1, Q1 | 3 |
| [ ] | INF-6 | Free-tier usage monitoring | infra | INF-1, INF-2 | |

## 4. Features

Each feature lists its tasks per codebase. `api` tasks can be built and tested before their UI.

### F1. API base, database and crypto

API-2: all spec 9.1 tables in `apps/api/src/db/schema.ts`, migrations in `apps/api/migrations` (`0001` makes `wallet_ledger`, `consent_audit_logs` and `admin_audit_logs` refuse UPDATE and DELETE). Enum-like columns are text with CHECK constraints. Where the spec lists no values I chose: `tenants.status` is `ACTIVE` or `SUSPENDED`; `wallet_ledger.entry_type` is the five types named in the spec (`CREDIT_TOPUP`, `DEBIT_OTP_OVERAGE`, `DEBIT_CAMPAIGN_HOLD`, `REFUND_FAILED_DELIVERY`, `ADMIN_ADJUSTMENT`); `games.id` is text (`perfect-pour`); `tenant_games.is_enabled` defaults to false. Change them in a new migration if they are wrong.

The customer loop, API-12 to API-19, DSH-3, DSH-4, DSH-6 and PLY-3 to PLY-9 (2026-12-25): owner sign-up, game setup, cafe page, OTP and consent, Perfect Pour, voucher and redeem. Checked by `apps/api/src/loop.db.test.ts` and one browser walk in `pnpm test:fullstack:headless`. Limits:

- Providers are mocks. The live email, WhatsApp and Turnstile adapters are not built (they need the accounts), and `createProviders` throws outside mock mode. The player sends the placeholder Turnstile token.
- No plan or wallet is enforced: an unpaid cafe can play, and OTPs are counted in `otp_usage_monthly` but not charged (API-24). Rate limits and the daily OTP breakers are enforced.
- The round token is a random session id bound to the player cookie, not a signed token.
- A script can still win; the win limit and the cafe's daily reward cap bound what it gains. Flagging of implausible scores is not built.
- Perfect Pour is computed from hold time, so it needs no physics step or delta clamp.
- Choices to confirm: owner session 7 days, player session 30 days, email verify link 24 hours, reset link 30 minutes, round 30 minutes.
- Not checked: a real phone, touch input on the game, scanning the voucher QR with a camera, and the Hindi texts.

The cafe directory batch, API-34, API-36, PLY-14, PLY-15 and DSH-5 (2026-12-25): public list with search and city filter, login, logout, consent at a new cafe, QR code and A3, A4 and A6 posters. Checked by `loop.db.test.ts` and `pnpm test:fullstack:headless`. Limits:

- API-35 and DSH-11 (done): one photo or logo for each cafe, shrunk in the browser to at most 300 KB, type checked from the bytes, served through the API. Before deploy: create the R2 bucket `phirse-images` (needs R2 enabled with a card).
- API-26 to API-30 and DSH-10 (done, mock providers only): the cost is held when the offer is made and each message that is skipped or fails is refunded. A message is never sent twice; if the Worker cannot tell whether it left, it is refunded and not resent. An hourly job queues again what never reached the queue. Network offers need the Pro plan and wait for Super-Admin approval (API-32, ADM-7); rejecting returns the money. Before live use: the live WhatsApp adapter is not built (no phone number ID is stored), the two marketing templates need Meta approval with a stop-link button, set the META_VERIFY_TOKEN Worker secret and the META_APP_SECRET integration, create the two queues, and check the Sarvam `v2` chat URL from the spec against Sarvam's current docs (the public page shows `v1`).
- QA-2 and QA-5 (done): security and state tests run against Postgres (API `loop.db.test.ts`, `providers/sarvam.test.ts`). The audit found every status change in the API guarded by the state it starts from, and one fault, now fixed: offers queued while the platform was closed were given up and refunded instead of waiting. In the new dashboard screens, slow answers could show under a changed choice; fixed. Older screens were not re-audited. Known limits: a Meta delivery report that arrives before the message id is saved is ignored; an interrupted send that did leave is refunded. The tap-size, viewport and screenshot checks belong to QA-3 and are not done.
- API-25, DSH-9, API-20 and PLY-11 (done): counts for today, 7 or 30 days, never a person. Returning players play without a new code, so the funnel need not fall at each step.
- API-31, API-33, ADM-6 and ADM-8 (done): cafe list with suspend and activate, consent and admin logs with players shown only as a short tag, code limits with a timed override. WhatsApp alerts stay empty until the Meta webhook (API-30).
- A cafe is listed only after its email is confirmed. The spec does not ask for this; it keeps made-up cafes off the list.
- The list is cached for 60 seconds through the Cache API, which works only on a custom domain. That has not been seen running.
- A lapsed cafe, or one with no game turned on, shows as unavailable.
- Not checked: a printed poster, scanning it with a phone, and the map link.

Privacy rights, API-21 and PLY-13 (2026-12-25): `/privacy` in the player app (notice in English and Hindi, stop link, delete my data, Grievance Officer), open while the platform is closed. The officer is entered on the admin Launch gate tab. Checked by `loop.db.test.ts` and `pnpm test:fullstack:headless`. Limits:

- Erasure empties the player row and keeps it, so counts and vouchers still add up. The number can sign up again as a new player.
- Erasure clears the IP hash and browser type from that player's consent log rows (migration `0007`); nothing else in the log can change.
- A player can erase, sign up again and pass the daily win limit a second time. The limit on codes per phone and the cafe's daily cap bound it. Closing it means remembering erased numbers, which is the owner's decision.
- "Reply STOP" is handled by the WhatsApp webhook (API-30).
- Offer emails carry a stop link built with `optOutToken`. An opt-out is for good; ticking a consent box again later does not undo it.
- The Hindi on the page needs a Hindi-speaking reviewer.

API-22 to API-24 and DSH-8 (done): a paid plan (or its 7 grace days) is now needed for new players, codes and rounds; a round already started can still finish and won vouchers can still be redeemed. Paying for the same tier adds a month to the paid-until date; changing tier starts a new month today and unused days are dropped, so cheap months cannot become Pro months (owner to confirm). Money counts only on a signed `order.paid` webhook. A code past the monthly quota is paid from the wallet before it is sent and returned if sending fails. Before live payments the owner must save the three Razorpay secrets, add the webhook `/v1/webhooks/razorpay` for `order.paid`, and turn on automatic payment capture in Razorpay. The live Razorpay calls and the checkout window have not been run against Razorpay.

API-3 (done): `pnpm db:seed` creates the closed `platform_config` row and the `perfect-pour` game (needs `SUPPORT_EMAIL`). The `create-admin` script is done (A-005): `pnpm dev:db:admin` locally, `pnpm admin:create` elsewhere. The hidden password prompt was checked on Windows by the owner (2026-12-13).

ADM-1 (task A-008, written 2026-12-13): two-step sign-in in the dashboard (email and password, then code), first-time authenticator setup with a QR code drawn from the `uqr` 0.1.3 matrix (no dependency of its own), recovery codes shown once, a session check on load and a Sign out button. The password stays in memory only. The Launch Gate and Pricing tabs follow in ADM-2 and ADM-3.

ADM-2 (task A-009, written 2026-12-13): the Launch gate page: status tag, confirmation dialog for the Live switch (written by hand, not the native `<dialog>`), readiness list, Coming Soon text form that sends only changed fields, and seven platform counts. "Go live" is disabled until pricing exists (the server refuses it too).

ADM-3 (task A-010, written 2026-12-13): the Pricing tab: current pricing, earlier versions, and a form that takes rupees, converts to paise with integer maths, and saves a new version after a confirmation dialog. Versions are never edited. Once one exists, "Go live" on the Launch gate is enabled.

API-10 (task A-011 is part 1, written 2026-12-14): `GET/PUT /v1/admin/integrations/secrets` (six secret names, AES-256-GCM, write-only, hint is the last four characters, audit rows carry no secret text) and `GET/PATCH /v1/admin/integrations/sarvam` (model, daily limit per cafe, on or off; enabling needs `SARVAM_API_KEY` saved first, `409 SECRET_NOT_CONFIGURED`). Part 2 (task A-012, written 2026-12-14): `POST /v1/admin/integrations/sarvam/test` and `.../razorpay/test` decrypt the saved key in memory and make one small call to the vendor (Sarvam V2 chat, Razorpay read of one order); the answer is `{ ok }` or a short reason, never vendor text. Meta WhatsApp is not tested yet because its check needs a phone-number ID and app ID that are not saved anywhere; that comes with the WhatsApp provider. API-10 is done: both parts accepted. The two real vendor servers refused fake keys and the API reported `REJECTED_KEY`; a success answer with a real key has not been seen yet.

ADM-4 (task A-013, written 2026-12-14): the AI and integrations tab: six write-only key rows with masked hints (a saved key can only be replaced, after a confirmation), Sarvam settings, and "Test connection" buttons for Sarvam and Razorpay that make real vendor calls on a click only. No Meta test yet.

API-11 (task A-014, written 2026-12-14): `GET/POST/PATCH /v1/admin/games`. A new game starts inactive (it must not be offered before its module exists in the player app); only a change to the default configuration raises `version`; the id never changes; there is no delete. The configuration JSON is kept out of the audit log.

ADM-5 (task A-015, written 2026-12-14): the Game catalog tab at `/admin/games`: one editable panel per game (name, description, default configuration as JSON text, on or off switch with a confirmation), a register form, version shown. Only changed fields are sent. Accepted 2026-12-25: the master took the task over after the first attempt re-read the list without end. Its plan's manual checks at 360 and 1280 px, with the API stopped, after deleting the session row and of the audit rows in `psql` were not run; component tests and one real-browser smoke run cover the flow.

API-9 (task A-007, written 2026-12-13): five Super-Admin routes: config get and patch (Coming Soon text, support email, live switch), pricing get and post, overview. Pricing is versioned (new row per save, newest is current); the switch to live is refused with 409 `PRICING_NOT_CONFIGURED` until a pricing row exists; every change is audited. The overview counts (tenants by status, players, completed sessions, vouchers, OTPs verified in 30 days) are the master's choice. Sarvam settings and secrets wait for API-10.

API-8 (tasks A-005 and A-006, written 2026-12-13): the spec leaves the admin session open, so the owner chose a **server-side session**: random token in an `HttpOnly`, `SameSite=Strict` cookie, only its SHA-256 stored in a new `admin_sessions` table, **8 hours in total and 30 minutes idle**, ended by deleting the row. Login limits (spec gives no numbers): 10 attempts per 15 minutes per email and 20 per IP, one constant. TOTP is written in-house (RFC 6238 test vectors, no dependency); an accepted code cannot be reused (`admins.totp_last_step`); ten recovery codes, stored as SHA-256 hashes. Done (A-005, A-006). The owner enrolled a real phone authenticator app and signed in with a fresh code (2026-12-13). Trade-offs from the spec: anyone who knows an admin email can lock that admin out for up to 15 minutes by using up the 10 attempts (counting only failures or a Turnstile check could ease it later), and the first enrolment needs only the password, so enrol right after creating the admin. Bcrypt cost stays 10 until the worker's timings and a Neon test say otherwise.

API-5: interfaces in `apps/api/src/providers/types.ts` (`WhatsAppProvider` with `sendOtp` and `sendTemplate`, `TurnstileVerifier`, `PaymentProvider` with `createOrder` and `parseWebhook`, `SarvamAIProvider.improveCopy`, `EmailProvider`) and mocks that write to a dev outbox, served at `GET /v1/dev/outbox` only when `DEV_MOCK_MODE=true` (otherwise 404). Outside mock mode `createProviders` throws, because the live adapters are built with the feature that needs each one. Razorpay and Sarvam adapters exist but have never been run against the vendors; live WhatsApp, Turnstile and email are not built. The outbox lives in the Worker's memory, which is enough for local runs and tests but is not shared between instances. Interfaces hold only the calls the spec needs today; extend them with the feature.

API-6: `RateLimiter` Durable Object (SQLite-backed, one instance per limited key, `env.RATE_LIMITER.getByName(key).hit(rules)`). `hit` counts one hit against several windows at once (for example 3 per 15 minutes and 5 per 24 hours) or refuses it with the seconds to wait; a refused hit counts nothing. The logic is in `src/rate-limit/hit-log.ts` and is tested in Node with `node:sqlite`; the real class was also run in local workerd (two hits allowed, third refused). Each hit is one Durable Object request against the free 100,000 a day.

API-4: `apps/api/src/crypto.ts` (Web Crypto, so it runs in Workers and Node). The spec's `HMAC-SHA384(password, PASSWORD_PEPPER)` does not say which is the key; I used the pepper as the key and the password as the message. AES keys come as a key ring (`current` version plus older ones for reading), stored as `base64(iv).base64(ciphertext + tag)` with the version in the table's version column. Tests compare the HMACs with Node's own implementation. The `create-admin` script (API-3) and the Postgres `crypt()` call (API-8, API-12) come next.

API-7: the gate covers `/v1/play/*` and `/v1/owner/*`, fails closed when no config row exists, and leaves `/health`, `/v1/platform/status`, `/v1/admin/*` and `/v1/privacy/*` open. The Hyperdrive binding in `wrangler.jsonc` is added in INF-1 (it needs the Hyperdrive id); until then only routes that need no database work in `wrangler dev`.

QA-1: `tests/fullstack/with-db.mjs` starts the throwaway Postgres, runs a command with `DATABASE_URL`, and always removes the container (`pnpm test:db` in `apps/api`). `pnpm test:fullstack:headless` (`stack.mjs`, 2026-12-25) adds migrate, seed, a Super-Admin, the built player and dashboard, the API under `wrangler dev` and a short smoke check in the installed Edge. A failure saves a screenshot and prints page errors only; DOM snapshots and network traces (spec 10.1) come with the wider suites in QA-3.

Local development (task A-001, no tracker ID): `pnpm dev:db:up`, `dev:db:migrate` and `dev:db:seed` in `apps/api` run a persistent Postgres on port 54329; `pnpm dev` reaches it through a local Hyperdrive connection string. The Hyperdrive `id` in `wrangler.jsonc` is a placeholder (Wrangler requires one) until INF-1.

API-1: Hono app with `/health`, a structured 404 and one error handler (`AppError` sends its own code; anything else is a generic `INTERNAL_ERROR` that never echoes the cause). Tests run the app with `app.request()` under Node, and `wrangler dev` served it in local workerd. pnpm 12 blocks dependency build scripts, so `apps/api/pnpm-workspace.yaml` allows `esbuild` and `workerd` (it holds settings only; it is not a workspace).

| St | ID | Task | Area | Needs | Spec |
| :-- | :-- | :-- | :-- | :-- | :-- |
| [x] | API-1 | Hono Worker scaffold, `/health`, structured errors | api | SHR-1, SHR-2 | 4 |
| [x] | API-2 | Drizzle schema, migrations, `CHECK` constraints | api | API-1, Q2, Q8, Q14, Q16 | 9.1 |
| [x] | API-3 | Bootstrap seed (`perfect-pour`, live = false, no pricing) and one-time `create-admin` script | api | API-2, Q9 | 10.1 |
| [x] | API-4 | Phone HMAC, AES-256-GCM with key versions, password pre-hash, PIN HMAC and OTP HMAC | api | API-1 | 5.2 |
| [x] | API-5 | Provider interfaces and mocks (WhatsApp, Razorpay, Turnstile, Sarvam), dev outbox | api | API-1 | 10 |
| [x] | API-6 | Rate limiter (Durable Object counters) | api | API-1, Q4 | 5.4 |
| [x] | SPK-1 | Spike: measure password hashing CPU time on a free Worker | api (throwaway) | Cloudflare login | 5.2 |
| [x] | QA-1 | `docker-compose.test.yml` and orchestrator with guaranteed teardown | tests | API-2 | 10.1 |

### F2. Launch Gate and Coming Soon

PLY-1, PLY-2 (task A-003): `apps/player` is Vite, TypeScript and plain DOM. It asks `/v1/platform/status` first and shows one of four screens (`loading`, `coming-soon`, `live`, `unavailable`); the shipped size is 53 KB against the 150 KB budget, checked by `pnpm check:budget`. In dev, Vite proxies `/v1` to the API on port 8787; cross-origin access for the deployed domains (CORS) is still to do with INF-5. The privacy link is left out until PLY-13. The state union comes from `packages/shared` (SHR-3).

DSH-1, DSH-2 (task A-004): `apps/dashboard` is React, Vite, Tailwind v4 and React Router. `/admin/*` is the Super-Admin area and never calls the gate; every other path is the partner area and shows Coming Soon while not live. The two areas cannot import each other (lint rule), and the `@theme` colour lock is tested. Choosing the area by hostname (`admin.phirse.in`) waits for INF-5.

| St | ID | Task | Area | Needs | Spec |
| :-- | :-- | :-- | :-- | :-- | :-- |
| [x] | API-7 | `platform_config`, gate middleware, `503 PLATFORM_NOT_LIVE`, `/v1/platform/status` | api | API-2, Q8, Q13 | 8.1 |
| [x] | PLY-1 | Player scaffold with 150 KB budget check | player | SHR-1, DES-4 | 4 |
| [x] | PLY-2 | Coming Soon screen | player | PLY-1, SHR-2, Q13 | 8.1 |
| [x] | DSH-1 | Dashboard scaffold, Tailwind `@theme` reset, role-isolated routes | dashboard | SHR-1, DES-4 | 4, 6.2 |
| [x] | DSH-2 | Partner "Launching Soon" screen | dashboard | DSH-1 | 8.1 |

### F3. Super-Admin

| St | ID | Task | Area | Needs | Spec |
| :-- | :-- | :-- | :-- | :-- | :-- |
| [x] | API-8 | Super-Admin auth with authenticator-app 2FA and recovery codes, RBAC, `admin_audit_logs` | api | API-3, SPK-1, Q3, Q9 | 5.2 |
| [x] | API-9 | Platform config and pricing endpoints, activation guard, platform KPIs | api | API-7, API-8 | 8.1, 8.2 |
| [x] | API-10 | Encrypted integration secrets and connection tests | api | API-4, API-8 | 5.2, 8.2 |
| [x] | API-11 | Game catalog endpoints | api | API-8 | 8.2 |
| [x] | ADM-1 | Sidebar layout and admin login | dashboard | DSH-1, API-8 | 8.2 |
| [x] | ADM-2 | Tab: Launch Gate and Overview | dashboard | ADM-1, API-9 | 8.2 |
| [x] | ADM-3 | Tab: Pricing and Plans | dashboard | ADM-1, API-9 | 8.2 |
| [x] | ADM-4 | Tab: AI and Integrations | dashboard | ADM-1, API-10 | 8.2 |
| [x] | ADM-5 | Tab: Game Catalog | dashboard | ADM-1, API-11 | 8.2 |

### F4. Partner onboarding and game setup

| St | ID | Task | Area | Needs | Spec |
| :-- | :-- | :-- | :-- | :-- | :-- |
| [x] | API-12 | Owner register and login, tenant scoping, email verification and password reset | api | API-2, API-7, SPK-1, Q3, Q15, Resend account | 5.2, 9.3 |
| [x] | API-13 | Tenant profile and per-game config | api | API-11, API-12 | 9.3 |
| [x] | DSH-3 | Onboarding: signup, profile, slug, accent color, staff PIN | dashboard | DSH-1, API-12, Q15 | 8.3 |
| [x] | DSH-4 | Multi-game configurator and live mobile preview | dashboard | DSH-3, API-13 | 8.3 |
| [x] | DSH-5 | QR code and Poster Studio (A3, A4, A6) | dashboard | DSH-3 | 8.3 |

### F5. Player OTP and consent

| St | ID | Task | Area | Needs | Spec |
| :-- | :-- | :-- | :-- | :-- | :-- |
| [x] | API-14 | Tenant lookup by slug | api | API-13, Q13, Q14 | 9.3 |
| [x] | API-15 | Send and verify 4-digit OTP (3 attempts, 5 minute expiry), Turnstile, quotas, circuit breakers, session cookie | api | API-4, API-5, API-6, Q5 | 5.4 |
| [x] | API-16 | Consent capture and immutable audit log | api | API-15, Q8 | 5.1 |
| [x] | PLY-3 | Slug loading, cafe theming with WCAG contrast, app state machine | player | PLY-1, SHR-3, API-14 | 6.4, 8.4 |
| [x] | PLY-4 | OTP bottom sheet (single autofill input, paste button) with DPDP checkboxes over animated backdrop | player | PLY-3, API-15, SHR-6 | 5.1, 8.4 |

### F6. Game: `perfect-pour`

| St | ID | Task | Area | Needs | Spec |
| :-- | :-- | :-- | :-- | :-- | :-- |
| [x] | PLY-5 | Lazy `GAME_REGISTRY` and conditional game picker | player | PLY-3, SHR-5 | 8.4 |
| [x] | PLY-6 | Canvas engine: physics, seed, delta clamp, DPR clamp | player | PLY-1, SHR-5 | 8.4 |
| [x] | PLY-7 | Web Audio, mute toggle, haptics | player | PLY-6 | 8.4 |
| [x] | API-17 | Session start and complete with anti-cheat validator | api | API-15, SHR-5 | 5.4 |
| [x] | PLY-8 | Score submit with offline retry | player | PLY-6, API-17 | 8.4 |

### F7. Vouchers and redemption

| St | ID | Task | Area | Needs | Spec |
| :-- | :-- | :-- | :-- | :-- | :-- |
| [x] | API-18 | Voucher issue, daily caps, expiry | api | API-17, Q7 | 5.4 |
| [x] | API-19 | Staff PIN redeem with 3-strike lockout; dashboard redeem by code (typed or scanned) | api | API-12, API-18 | 5.4 |
| [x] | PLY-9 | Win screen with live voucher (QR code, watermark; the countdown was removed 2026-12-27, staff PIN entry, status polling to Redeemed); near-miss retry and consolation | player | PLY-8, API-18 | 8.4 |
| [x] | DSH-6 | Counter redeem page `/redeem` with QR scanner and code entry | dashboard | DSH-3, API-19 | 8.3 |

### F8. Growth extras

| St | ID | Task | Area | Needs | Spec |
| :-- | :-- | :-- | :-- | :-- | :-- |
| [x] | PLY-10 | Story share card via Web Share | player | PLY-9, DES-6 | 8.4 |
| [x] | API-20 | Anonymous daily cafe high score | api | API-17 | 8.4 |
| [x] | PLY-11 | High score pill | player | PLY-3, API-20 | 8.4 |
| [x] | PLY-12 | Manifest and service worker | player | PLY-1, DES-7 | 4 |
| [x] | DSH-7 | Dashboard PWA manifest | dashboard | DSH-1, DES-7 | 4 |

### F9. Privacy rights (always on)

| St | ID | Task | Area | Needs | Spec |
| :-- | :-- | :-- | :-- | :-- | :-- |
| [x] | API-21 | Opt-out by signed link; erasure request and confirm (OTP paid by PhirSe, no cafe) | api | API-15 | 5.1 |
| [x] | PLY-13 | `/privacy` portal, English and Hindi | player | API-21, SHR-6, Q6 | 5.1 |

### F10. Wallet and billing

| St | ID | Task | Area | Needs | Spec |
| :-- | :-- | :-- | :-- | :-- | :-- |
| [x] | API-22 | Double-entry `wallet_ledger`, idempotency, row locks (one client per transaction) | api | API-2, Q2 | 5.4 |
| [x] | API-23 | Razorpay top-up, plan subscribe, signed webhook | api | API-5, API-22, Q11, Q16 | 9.3 |
| [x] | API-24 | Monthly OTP quota and overage debit | api | API-15, API-22, Q5 | 5.4 |
| [x] | DSH-8 | Billing UI: wallet, plan switcher, OTP quota bar | dashboard | DSH-3, API-23 | 8.3 |

### F11. Analytics

| St | ID | Task | Area | Needs | Spec |
| :-- | :-- | :-- | :-- | :-- | :-- |
| [x] | API-25 | Anonymous funnel and reachable audience counts, zero PII | api | API-16, API-19, Q14 | 8.3, 9.3 |
| [x] | DSH-9 | Analytics page | dashboard | DSH-3, API-25 | 8.3 |

### F12. Campaigns and WhatsApp blasts

| St | ID | Task | Area | Needs | Spec |
| :-- | :-- | :-- | :-- | :-- | :-- |
| [x] | API-26 | Sarvam copy improver with injection defense, output filter, daily limit | api | API-10, API-12 | 5.3 |
| [x] | API-27 | Estimate and create campaign, wallet hold | api | API-22, API-25 | 9.3 |
| [x] | API-28 | Queue stage 1: audience snapshot with 7 and 14 day cooldowns | api | API-27, Q12 | 3, 9.2 |
| [x] | API-29 | Queue stage 2: throttled send, retry, dead-letter queue | api | API-5, API-28 | 9.2 |
| [x] | API-30 | Meta webhooks: delivery status, STOP opt-out, refunds | api | API-29 | 9.2 |
| [x] | DSH-10 | Blast composer with templates, estimator, Improve Copy | dashboard | DSH-3, API-26, API-27 | 8.3 |

### F13. Admin oversight

| St | ID | Task | Area | Needs | Spec |
| :-- | :-- | :-- | :-- | :-- | :-- |
| [x] | API-31 | Tenant list, suspend and activate, city list | api | API-8, API-12 | 8.2 |
| [x] | API-32 | Campaign moderation queue | api | API-8, API-27 | 8.2 |
| [x] | API-33 | Compliance and audit log endpoints, OTP breaker override | api | API-8, API-16 | 8.2 |
| [x] | ADM-6 | Tab: Tenants and Cafes | dashboard | ADM-1, API-31 | 8.2 |
| [x] | ADM-7 | Tab: Campaign Moderation | dashboard | ADM-1, API-32 | 8.2 |
| [x] | ADM-8 | Tab: Compliance and Audit | dashboard | ADM-1, API-33 | 8.2 |

### F14. Public cafe directory

| St | ID | Task | Area | Needs | Spec |
| :-- | :-- | :-- | :-- | :-- | :-- |
| [x] | API-34 | Listing fields, reserved slugs, public directory endpoint with response caching and search rate limit | api | API-13, Q19, Q20 | 8.5, 9.1 |
| [x] | API-35 | Cafe image upload, validation and storage | api | API-13, Q17 | 8.5 |
| [x] | API-36 | Consent at a new cafe for a logged-in player; logout | api | API-16 | 8.5, 5.1 |
| [x] | PLY-14 | Home page: list, search, city filter, cards, lazy chunk | player | PLY-3, API-34 | 8.5 |
| [x] | PLY-15 | Header login (choose cafe first), logout, consent-only step | player | PLY-4, PLY-14, API-36 | 8.5 |
| [x] | DSH-11 | Listing settings: city, area, address, image, hide toggle | dashboard | DSH-3, API-34, API-35 | 8.5 |

### F15. Spotify song requests (blocked)

Do not start. See spec 8.6 for the reason, unblock conditions and agreed design.

| St | ID | Task | Area | Needs | Spec |
| :-- | :-- | :-- | :-- | :-- | :-- |
| [!] | API-37 | Cafe Spotify connection, search, request queue, location check, limits | api | Spotify written permission, Q18 | 8.6 |
| [!] | PLY-16 | Song search with suggestions and request screen | player | API-37 | 8.6 |
| [!] | DSH-12 | Connect Spotify, view and remove requests, set limit | dashboard | API-37 | 8.6 |

## 5. Quality gates and delivery

| St | ID | Task | Area | Needs | Spec |
| :-- | :-- | :-- | :-- | :-- | :-- |
| [x] | QA-2 | Security and state-overlap test suites against Docker Postgres | tests | features | 10.2 |
| [ ] | QA-3 | Playwright flows at four viewports, including multi-game | tests | features | 10.2 |
| [x] | QA-4 | Anti-slop gate and bundle budget gate in CI | tests | DES-1, PLY-1, DSH-1 | 10.2 |
| [x] | QA-5 | State-overlap audit | all | features | 2.1 |
| [ ] | QA-6 | Adversarial code and security review loop (score at least 9.0, max 4 rounds) | all | QA-2 | 2.2 |
| [ ] | QA-7 | Full-stack QA and UI/UX loop (score at least 9.0, max 4 rounds) | all | QA-3 | 2.3 |
| [ ] | QA-8 | Real-device check: Google sign-in in phone browsers and the in-app browser message, QR scan on iPhone and Android, voucher screen, first tap of "Share your win" on mobile data | tests | PLY-4, PLY-9, DSH-6 | 5.4 |
| [x] | REL-1 | Setup docs and `.env.example` | docs | QA-7 | 11 |
| [~] | REL-2 | Promote to production. First promotion and deploy on 2026-12-26 with the platform closed. Opened on 2026-12-27. QA-7 is still open | infra | QA-7, INF-4 | 4.1 |

## External prerequisites (owner: you)

These are accounts and approvals that code cannot create. Mocks cover local work until they exist.

| St | Item | Blocks live use of |
| :-- | :-- | :-- |
| [x] | `bytefwd.tech` zone moved to Cloudflare and Active (2026-12-26), keeping the Zoho, Vercel and Resend records; the app hosts were made by the first deploy (2026-12-26) | INF-5 |
| [x] | Cloudflare and Neon accounts | INF-1, INF-2 |
| [x] | Cloudflare R2 enabled, card on file (free allowance, billed only above it) | cafe images |
| [x] | Resend account (free plan), `bytefwd.tech` sending subdomain verified, webhook created and its secret stored in GitHub (2026-12-26); the live route rejects unsigned posts, and no real event has been seen yet | owner mail and offers |
| [x] | Google OAuth client (one for local and production), both redirect URIs added, app published (2026-12-26). Privacy link moved to `https://play-phirse.bytefwd.tech/privacy` and the credentials were accepted on production (2026-12-27). A complete sign-in on the live player site worked after the platform opened (2026-12-27) | customer sign-in |
| [x] | Razorpay connected in live mode: keys and the `order.paid` webhook saved in Super-Admin and confirmed end to end (2026-12-27) | billing |
| [x] | Sarvam API key. Tested live (2026-12-26): both models answered in English, Hindi and Hinglish in under 1.2 s and passed the output filter. Saved in the Super-Admin screen of production and turned on (2026-12-27), model `sarvam-105b-conversations`, 20 requests per cafe per day | copy improver |
| [x] | Grievance Officer: ByteFwd Support, hello@bytefwd.tech (2026-12-25). The owner confirmed the mailbox receives mail (2026-12-26) | `/privacy` |
| [ ] | Written permission and quota from Spotify (very unlikely) | F15 |

WhatsApp messages, Razorpay payments and Sarvam usage are paid services. The free-tier goal covers hosting and database only.

## Free-tier limits to design around

Checked on 2026-12-05 against the [Cloudflare pricing page](https://developers.cloudflare.com/workers/platform/pricing/) and [Neon pricing page](https://neon.com/pricing). Cloudflare daily limits are per account.

| Limit | Effect on PhirSe |
| :--- | :--- |
| Workers: 100,000 requests/day, 10 ms CPU per request | OWASP-level password hashing does not fit inside the Worker (measured, see [spike results](#spike-results-password-hashing)), so hashing runs in Postgres (Q3) |
| 10 ms CPU also applies to every other request (not yet measured) | Measure a normal Hono + Drizzle + `pg` request and the anti-cheat replay (API-17) when built; if they cannot fit, the paid plan is needed |
| KV: 1,000 writes/day | Not used for rate limits (Q4) |
| Durable Objects: 100,000 requests/day, SQLite-backed only | Caps rate-limit checks per day (confirm limits in INF-1) |
| Queues: 10,000 operations/day, 24 hour retention | Caps daily blast volume; failed batches cannot wait longer than a day |
| The cafe list needs no login and shares the daily request and query limits | A bot could use up the quota for every environment: cache and rate-limit it (API-34), and check whether cached hits still count as requests |
| Hyperdrive: 100,000 queries/day | Caps database queries per day |
| Neon: 1 GB storage and 100 compute-hours per project per month | Writes block when full; compute stops until next month when hours run out |
| Neon: sleeps after 5 idle minutes, cannot be disabled | First request after idle is slower. Do not add keep-alive pings: they burn the monthly hours |

## Spike results: password hashing

SPK-1, 2026-12-05. Throwaway Worker on the free plan, requests sent one at a time from one location, then deleted. CPU times come from `wrangler tail`, which sampled only part of the requests.

| Variant | Requests failed (503 or error) | CPU time seen |
| :--- | :--- | :--- |
| PBKDF2-SHA256, 100,000 iterations | 0 of 40, then 13 of 300 | median 16 ms |
| PBKDF2-SHA256, 600,000 iterations | 40 of 40 | not supported: Workers refuses more than 100,000 iterations |
| scrypt N=2^14, r=8, p=5 | 23 of 40 | up to 249 ms |
| scrypt N=2^17, r=8, p=1 | 34 of 40 | up to 464 ms |

Argon2id was not tested (needs a WebAssembly package).

## Open questions

Asked when the listed task is about to start. Q2, Q8 and Q12 to Q16 come from gaps or conflicts in the spec; Q17 to Q20 from the cafe directory and song requests.

| # | Question | Tasks | Answer |
| :-- | :-- | :-- | :-- |
| Q1 | Is `phirse.in` registered? What hostnames for dev and QA? | INF-5 | Not decided. The spec uses `phirse.in` names. |
| Q2 | Database driver: spec says Neon HTTP, which cannot run the interactive `SELECT ... FOR UPDATE` the wallet needs. Hyperdrive with node-postgres, or Neon WebSocket pool? | API-2, API-22 | Hyperdrive with `pg`, caching disabled. |
| Q3 | Password and PIN hashing under the 10 ms CPU limit: paid Workers plan, a lighter algorithm, or another approach? | API-8, API-12 | Peppered bcrypt in Neon through `pgcrypto` (spec 5.2). Staff PIN: keyed HMAC. Choose cost 10 or 12 after measuring. |
| Q4 | Rate limit counters: Durable Objects, Postgres, or KV on a paid plan? | API-6 | Durable Objects. |
| Q5 | OTP quota used up and wallet empty: block OTPs, or allow a debt? | API-15, API-24 | Block new OTPs (2026-12-06). Players with a valid session still play. |
| Q6 | Which app serves the `/privacy` page, and on which domain? | PLY-13 | Player app, `play.phirse.in/privacy` (2026-12-06), in its own lazy chunk. |
| Q7 | Voucher lifetime: is the 5 minute countdown the expiry itself, or only the on-screen anti-screenshot timer? | API-18 | A voucher is valid until 23:59:59 India time on the day it is won (2026-12-06). The 5 minute countdown only proved the screen is live (removed 2026-12-27; the drifting watermark does that now). Changed 2026-12-26: the cafe chooses 1 to 30 days (default 1), counted from the day it is won. |
| Q8 | Schema gaps: no table for admin accounts; `consent_audit_logs` lacks `user_agent`; `platform_config` has one Coming Soon text but the panel edits separate player and partner texts. Confirm additions. | API-2, API-7, API-16 | Yes, add all three. |
| Q9 | How is the first Super-Admin credential supplied? Is two-factor login needed? | API-3, API-8 | Created once by a command-line script (email and password, nothing stored in the repo). Login needs password plus authenticator-app code (TOTP) with recovery codes (2026-12-06). |
| Q10 | Promotion between branches: pull requests only? Note branch protection on private free repos may need GitHub Pro. | FND-6 | Pull requests, merged by you, no branch protection (2026-12-06). Revisit if the team grows. |
| Q11 | Plan subscription: automatic recurring charge, or manual monthly payment? | API-23 | Manual monthly payment through Razorpay (2026-12-06). |
| Q12 | A `NETWORK_ALL` blast has no relationship with the sending cafe for most recipients. How does the 14 day per-cafe cooldown apply, and where is it stored? | API-28 | Network blasts: the existing 7 day global cap plus one 14 day pause per player across all cafes (`players.last_network_blast_at`). Own-cafe blasts keep the per-cafe 14 days (2026-12-06). |
| Q13 | Section 8.4 has the player read `platform_live` from `/v1/play/tenants/:slug`, but section 8.1 returns 503 for every `/v1/play/*` route while not live. Should the player call `/v1/platform/status` first? | API-7, API-14, PLY-2 | Yes: status first, cafe endpoint only when live (2026-12-06). |
| Q14 | The analytics funnel starts at "Scans" (section 8.3), but no table in section 9.1 stores scans. How are scans recorded and counted? | API-2, API-14, API-25 | Count cafe page opens per cafe per day in `tenant_daily_scans`, no personal data (2026-12-06). |
| Q15 | Cafe owners can register and log in, but the spec has no password reset or email verification. Add them, and with which email provider? | API-12, DSH-3 | Yes: email verification and reset link, sent through Resend free plan (2026-12-06). Needs the domain first. Until then owners are reset by hand. Plan limits (reported 3,000 a month, 100 a day) to be re-checked on resend.com. |
| Q16 | `tenants` has a plan tier but no paid-until date, so an unpaid plan never lapses. What is the billing period and what happens on non-payment? | API-2, API-23 | Monthly. `plan_paid_until`, 7 day grace, then lapsed: no new sessions, OTPs or blasts, listed as unavailable; won vouchers still redeemable (2026-12-06). |
| Q17 | Where are cafe images stored (for example Cloudflare R2), with what size limit? Check whether enabling it needs a payment method. | API-35 | Cloudflare R2, one bucket per environment, 300 KB limit after resize (2026-12-06). Sources say a card on file is needed; you accepted that. Re-check limits on Cloudflare's pricing page before enabling. |
| Q18 | Song requests: how close must a customer be, and how does the cafe set its location? | API-37 | |
| Q19 | A cafe card shows the current reward. Which one if the cafe has several games? | API-34 | The first enabled game's reward (2026-12-06). |
| Q20 | Is a cafe that has not yet filled in city, address or image still listed? Should city come from a fixed list, so spellings do not split the filter? | API-34 | Listed only when city and address are filled; photo optional. City is chosen from a Super-Admin managed list (`cities` table, none seeded) (2026-12-06). |
