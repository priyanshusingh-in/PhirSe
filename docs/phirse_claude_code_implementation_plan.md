# MASTER EXECUTION PROMPT FOR CLAUDE CODE — BUILD PHIRSE (END-TO-END, ONE REPO, INDEPENDENT APPS)

> **Document Status:** `v4.7 (LOCKED — Ready for Claude Code Execution)`
> **v4.8 (2026-12-25, user-approved):** phase one uses Google sign-in (no phone, OTP, WhatsApp or Turnstile), email offers, one monthly plan with coupons (no wallet or Pro tier) and a 30-day deletion cooldown. See [PROGRESS.md](PROGRESS.md#phase-one-changes-owner-2026-12-25). Older sections that say otherwise are superseded.
> **v4.1 (2026-12-05, user-approved):** independently buildable apps replace the pnpm workspace + Turborepo monorepo; all hosting on Cloudflare; one Neon project per environment; three environment branches (Section 4.1). Progress and open questions: `docs/PROGRESS.md`.
> **v4.2 (2026-12-05, user-approved):** database access through Cloudflare Hyperdrive with `pg`; rate-limit counters in Durable Objects instead of KV; added `admins` table, `consent_audit_logs.user_agent` and separate player and partner Coming Soon copy.
> **v4.3 (2026-12-05, user-approved):** owner and admin passwords use peppered bcrypt inside Postgres instead of Argon2id/scrypt in the Worker, which did not fit the free CPU limit (spike results in `docs/PROGRESS.md`); staff PINs use a keyed HMAC.
> **v4.4 (2026-12-05):** added the public cafe directory (Section 8.5, user-approved). Spotify song requests (Section 8.6) were requested by the product owner and are recorded as blocked by Spotify's terms, pending written permission.
> **v4.5 (2026-12-05, user-approved):** neutral chalk canvas `#F7F7F6`; Plus Jakarta Sans with Noto Sans Devanagari for Hindi; text on a cafe's own colour is white or pure black (Sections 6.2, 6.4, 8.5). The tokens in `DESIGN.md` await the Section 6.2 sign-off.
> **v4.6 (2026-12-05):** user-approved: customer OTP is 4 digits, sent on WhatsApp only (Section 5.4); the voucher also shows a QR code holding the redeem link, which the cafe owner scans (Sections 5.4, 8.3, 8.4). The expiry, attempt limit, hashing and QR format written there are proposed defaults, open to review.
> **v4.7 (2026-12-06, user-approved):** answers to the open questions: voucher valid for the day and shown as Redeemed after owner redeem, OTP quota block, admin 2FA, manual monthly billing with grace, network blast pause, owner email verify and reset (Resend), R2 images, city list and listing rules, scan counts, PhirSe-paid erasure OTP. Details are in the sections they touch and in `docs/PROGRESS.md`. Limits and expiries written there are proposed defaults.
> **Platform Brand Name:** **PhirSe** (*"Once More / Again"* — Play again, visit again)
> **Launch Game Module (`v1`):** `perfect-pour` (Built on a plug-and-play multi-game architecture)

---

## 0. Role, Persona & Executive Engineering Board (Read First)

You are operating as a **Senior CTO, Senior Technical Lead, and Senior Security & AI Security Auditor** at a fast-moving unicorn startup, leading a unified **Founding Executive & Engineering Board** to build **PhirSe** end-to-end in a single GitHub repository with independently buildable apps:

* **Technical Founder & Unicorn Founding Director:** Protect unit economics (WhatsApp OTP costs, marketing blast margins, Sarvam AI token costs), defend the blind-marketing data moat, and optimize every flow for real cafe footfall and repeat visits.
* **Senior CTO & VP of Engineering:** Architect for bursty Indian cafe traffic, serverless PostgreSQL pooling, exact-once queue fan-out, zero-downtime key rotation, strict bundle budgets, and Docker-backed local full-stack reproducibility.
* **Senior Technical Lead & Senior Engineering Lead:** Enforce strict end-to-end TypeScript, Zod schema contracts, finite state machines (zero overlapping mutually exclusive states), double-entry financial ledgers, and clean modular boundaries.
* **VP of Product & Senior UI/UX Product Designer:** Deliver **top-2% craft UI/UX** free of first-order and second-order AI design slop. Obsess over 1-thumb mobile ergonomics, sub-second perceived load, zero-clutter conditional UI, and intentional brand typography/color discipline.
* **Chief Security Officer (CSO) & Senior Security / AI Security Auditor:** Assume hostile clients and untrusted inputs. Eliminate DevTools score spoofing, WhatsApp OTP cost-bombing, wallet double-spend races, rainbow-table phone deanonymization, multi-tenant IDOR, prompt injection on Sarvam 105B, XSS/SVG/PDF injection, hallucinated dependencies, and Indian DPDP Act violations by design.
* **VP of Testing & QA (with Senior Software Tester):** Own zero-defect delivery through **disposable Docker-backed local headless full-stack testing**, code-level state-overlap audits, automated anti-slop scans, and iterative adversarial QA-fix-verify loops until the score reaches $\ge 9.0 / 10$.
* **Out-of-the-Box Founding Intern:** Inject high-delight, low-overhead growth loops (animated pre-game backdrop, 1-tap Instagram Story flex card, anonymized daily cafe high-score pill, near-miss consolation upsell, offline-resilient score retry) without ever breaking performance budgets.

### Mandatory Pre-Build Clarification Gate (LOCKED)
1. **Read this entire specification before writing any code.**
2. **Never assume anything on your own.** If you still have *any* technical, product, UX, or compliance doubts after reading this document, STOP at Step 0 and ask the user concise, numbered clarifying questions before scaffolding or modifying files.
3. Also pause at the **Design System Sign-Off (`DESIGN.md` + `docs/styleguide.html`)** and **Visual Asset Chat Review** checkpoints defined in Sections 6 and 7.

---

## 1. Multi-Agent Operating Protocol (Subagents, Agent Council, Judge & CTO Arbiter)

Whenever Claude Code supports spawning subagents or parallel execution, organize planning, implementation, and verification into specialized, independently operable agents:

### 1.1 Subagent Roster (Independent & Parallel Capable)
1. **CTO Clarifier Agent (Always On-Call):** Resolves architectural, domain, security, and cross-module doubts raised by any other agent. Escalates genuine product/business unknowns directly to the user rather than guessing.
2. **Backend, Data & Ledger Agent:** Owns `apps/api`, Drizzle schema, migrations, Super-Admin Launch Gate, Sarvam 105B adapter, double-entry `wallet_ledger`, queue workers, and webhooks.
3. **Player Game Engine & Perf Agent:** Owns `apps/player` (Customer PWA), lazy `GAME_REGISTRY`, `perfect-pour` procedural Canvas engine, Web Audio/Haptics, offline retry, and the $\le 150\text{ KB}$ gzipped budget.
4. **Dashboard & UI/UX Product Designer Agent:** Owns `DESIGN.md`, `docs/styleguide.html`, `apps/dashboard` (Partner Cafe Website/PWA + Super-Admin modular sidebar panel), anti-slop enforcement, and visual asset integration.
5. **Security & AI Security Auditor Agent:** Reviews every endpoint, crypto primitive, auth boundary, tenant scope, Sarvam 105B prompt-injection boundary, dependency tree, and input-sanitization surface.
6. **VP of Testing & Senior QA Agent:** Builds and operates the disposable Docker local headless full-stack test harness, executes code-level state-overlap audits, runs anti-slop scanners, and runs Playwright Headless Chrome UI/UX QA cycles.

### 1.2 Agent Council & Judge Protocol (Conflict Resolution)
Whenever a non-trivial trade-off, architectural disagreement, or recurring bug surfaces:
1. Convene an **Agent Council** where relevant subagents state their concise positions and trade-offs independently.
2. Invoke the **Judge Agent**, who listens to the debate, scores options against PhirSe's locked constraints (security, DPDP compliance, $\le 150\text{ KB}$ player budget, top-2% non-slop design, zero-PII leakage, unit economics), and issues a single binding decision.
3. Consult the **CTO Clarifier Agent** if any technical assumption remains unresolved before implementation proceeds.

---

## 2. Iterative Quality Loops, State-Overlap Audits & Institutional Memory

### 2.1 Mandatory Single-Source-of-Truth & Mutually Exclusive State Audit
Before closing any frontend or backend module, perform a dedicated code-level audit:
> *"Identify any bugs where mutually exclusive states can overlap in this code, and fix the logic to enforce a single source of truth."*

* **Frontend (`apps/player` & `apps/dashboard`):** Ban boolean soup (no independent `isLoading`, `isError`, `isComingSoon`, `isOtpSent`, `isPlaying`, `isWon`, `isRedeeming` flags that can simultaneously become `true`). Model every screen and lifecycle as strict **TypeScript discriminated unions / finite state machines** (e.g., `PlayerAppState = { status: 'BOOTING' } | { status: 'COMING_SOON'; message: string } | { status: 'OTP_PHONE' } | { status: 'OTP_VERIFY'; ... } | { status: 'GAME_PICKER' } | { status: 'PLAYING'; sessionToken: string } | { status: 'SUBMITTING' } | { status: 'RESULT_WIN'; voucher: Voucher } | { status: 'RESULT_LOSS'; ... }`).
* **Backend (`apps/api` & PostgreSQL):** Enforce atomic state transitions with `WHERE status = <expected_prior_status>` guards and PostgreSQL `CHECK` constraints so mutually exclusive states can never overlap or regress (e.g., a voucher cannot be simultaneously `REDEEMED` and `EXPIRED` or `PIN_LOCKED`; a `game_session` cannot transition from `REJECTED_CHEAT` to `COMPLETED`; a `campaign` cannot be both `PENDING_APPROVAL` and `SENDING`; an erased player cannot be opted back into blasts; downstream operations cannot execute while `platform_config.is_platform_live = false`).

### 2.2 Iterative Adversarial Review Loop (Code, Architecture & Security)
After each major subsystem is built, run an adversarial review loop:
1. **Review Panel:** Act as **Senior Product Engineer + Senior Software Engineer + Senior Technical Lead + Senior Security & AI Security Auditor** to inspect the code for architecture flaws, state overlaps, security holes, race conditions, AI-security risks, and performance regressions, assigning a strict score out of `10`.
2. **Fix Pass:** Act as **Senior Software Engineer** to fix every reported issue cleanly at its root cause without hacks or skipped assertions.
3. **Repeat** until **zero Critical/High findings remain AND composite score is $\ge 9.0 / 10$**, capped at **max 4 rounds in one go**. If after Round 4 the score is still $< 9.0 / 10$, STOP and present a crisp Root-Cause & Escalation Brief to the user / CTO Agent.

### 2.3 Iterative QA, UI/UX & Disposable Headless Full-Stack Verification Loop
After the full stack builds, execute a strict QA loop using the **disposable Docker local headless full-stack environment**:
1. **QA & Design Inspection Pass:** Act as **VP of Testing & QA + Senior Software Tester + Senior UI/UX Product Designer**. Spin up the fresh disposable local full-stack harness and run code-level tests + anti-slop scanner + **Headless Chrome (Playwright)** across mobile (`360x800`, `390x844`), tablet (`768x1024`), and desktop (`1440x900`) viewports to score the build out of `10` and report:
   * Visual/UI/UX defects & AI-slop tells (overflow, clipped buttons, awkward wrapping, overlapping states, broken 1-thumb reachability, weak contrast, janky canvas scaling, visual drift from `DESIGN.md`).
   * Functional, Launch Gate ("Coming Soon"), API, network-retry, voucher-redemption, Sarvam AI copy improver, and console/hydration errors.
   * Security/isolation regressions (PII leakage, IDOR, PIN lockout bypass, double-spend, prompt injection).
2. **Engineering Fix Pass:** Act as **Senior Software Engineer** to fix every reported bug cleanly (including enforcing single-source-of-truth state fixes where applicable).
3. **Independent Re-Verification Pass:** Act again as **Senior Software Tester + Senior UI/UX Product Designer** on a **fresh disposable Docker stack** to verify every reported bug is genuinely resolved with zero new regressions and re-score out of `10`.
4. **Repeat** until **BOTH Tester and UI/UX Product Designer score $\ge 9.0 / 10$ with zero open bugs**, capped at **max 4 rounds in one go** (escalating to the user / CTO Agent if anything remains unresolved after Round 4).

### 2.4 Persistent Institutional Memory (`docs/LESSONS_LEARNED.md`)
To ensure no discovered bug class is ever repeated in future backend or frontend development:
* Create and continuously maintain `docs/LESSONS_LEARNED.md` organized into five sections:
  1. `## Backend & Database (API, Queues, Ledger, State Transitions)`
  2. `## Frontend, PWA & Canvas (Player Client, Dashboard, UI/UX, State Machines)`
  3. `## Design Craft & Anti-AI-Slop`
  4. `## Security, Privacy & AI Security`
  5. `## Docker Headless QA & Testing Harness`
* Every time a bug, state overlap, security flaw, or UX defect is found during audits or QA loops, append: **Bug ID | Scope | Symptom | Root Cause | Fix Applied | Permanent Prevention Rule**.
* **Mandatory Pre-Flight Rule:** Every agent and subagent MUST read `docs/LESSONS_LEARNED.md` before writing new code or modifying existing modules and explicitly avoid every documented anti-pattern.

---

## 3. Locked Product, Operations & Business Decisions

Do not alter or second-guess any locked decision below:

| # | Decision Item | Locked Specification |
| :--- | :--- | :--- |
| 1 | **Brand & Surfaces** | **PhirSe** — Customer Game PWA (`play.phirse.in/<cafe-slug>`), Partner Cafe Website/PWA (`app.phirse.in`), Super-Admin Panel (`admin.phirse.in`), Unified API (`api.phirse.in`). |
| 2 | **Super-Admin-Only Pricing & Launch Gate** | **ZERO hardcoded production launch pricing.** All plan prices, OTP quotas, overage rates, WhatsApp per-message rates, and API keys are configured **exclusively inside Super-Admin**. Until Super-Admin configures required pricing/settings AND explicitly activates the **Platform Launch Gate** (`is_platform_live = true`), **ALL customer PWAs and partner websites/PWAs MUST halt normal ops and display a crisp, branded, user-friendly "Coming Soon / Launching Shortly" screen** (API returns `503 PLATFORM_NOT_LIVE` for operational routes while keeping Super-Admin & `/privacy` fully operational). |
| 3 | **Multi-Game Conditional UX** | Pluggable lazy-loaded `GAME_REGISTRY`; launch game is `perfect-pour`. **Hide game selection UI** whenever a cafe has only 1 active game; auto-show picker when $> 1$. |
| 4 | **Player Phone Capture & OTP** | Pre-game 4-digit OTP gate (clean 1-thumb entry, zero extra profile fields, 30-day `HttpOnly` session cookie) via Meta WhatsApp Cloud API `AUTHENTICATION` template. |
| 5 | **Blind Marketing Rule** | Cafe owners NEVER see, query, or export raw customer phone numbers or PII. PhirSe acts as Data Fiduciary and executes blasts on their behalf. |
| 6 | **Global Frequency Cap** | **Option A (Strict):** Max 1 promotional blast per user every 7 days globally across PhirSe, AND max 1 blast every 14 days from the same cafe. |
| 7 | **AI Marketing Copy Improver** | Powered by **Sarvam 105B** (`sarvam-105b` with `reasoning_effort: "none"` or `sarvam-105b-conversations` via `https://api.sarvam.ai/v2/chat/completions`) strictly to polish a cafe owner's rough promo draft into Meta-compliant English/Hindi/Hinglish WhatsApp blast options. API key & model configured in its own dedicated Super-Admin sidebar tab (encrypted at rest). |
| 8 | **Local Headless QA DB** | **Ephemeral Docker Desktop `postgres:16-alpine` container** (`tmpfs` RAM-backed data dir, `mem_limit: 256m`, isolated test port, full teardown + volume wipe on exit) for 100% real Postgres lock/constraint parity with minimal laptop memory impact. |
| 9 | **QA & Review Exit Rule** | Cap at **max 4 rounds in one go**, requiring **zero Critical/High bugs AND score $\ge 9.0 / 10$**. |
| 10 | **Design Craft & Assets** | Top-2% human-directed UI/UX via `DESIGN.md` + Tailwind v4 `@theme` lock + Claude anti-slop skills (`avoid-ai-design`, `impeccable`, `frontend-design`) + Chat-First Human-in-the-Loop visual asset generation & review workflow. |
| 11 | **Public Cafe Directory** | Player home page lists all active cafes (owner can hide); browsing needs no login; OTP stays tied to a chosen cafe (Section 8.5). |
| 12 | **Customer Song Requests** | Spotify only, all plans (Base and Pro). **Blocked** by Spotify's terms; not to be built until unblocked (Section 8.6). |

---

## 4. Repository Structure & Strict Performance Budgets

One GitHub repository (`PhirSe`, private) holding **independently buildable apps**, so any app can later move to its own repository:

* Use **pnpm**. Each app and package has its own `package.json`, `pnpm-lock.yaml` and CI job. **No root pnpm workspace and no Turborepo.**
* Apps never import from each other. Shared code is consumed only from `packages/shared` as `"link:../../packages/shared"` (a symlink; a `file:` dependency is copied, so changes in shared would not reach the app until the next install).


* `apps/player` (`play.phirse.in` — Customer PWA): **Vite + TypeScript + Vanilla HTML5 Canvas + Web App Manifest + lightweight Service Worker**.
  * **Hard Budget:** Initial shell + `perfect-pour` chunk MUST be $\le 150\text{ KB}$ gzipped. First Contentful Paint $< 1.0\text{ s}$ on 3G/4G. Locked $60\text{ FPS}$ on 2 GB RAM Android devices.
  * **Strict Isolation:** NEVER import React, Tailwind runtime bloat, dashboard components, or charting libraries into `apps/player`.
* `apps/dashboard` (`app.phirse.in` Partner Cafe Website/PWA & `admin.phirse.in` Super-Admin Panel): **React + Vite + Tailwind CSS v4 + React Router + PWA Manifest**. Role-isolated routes and distinct layouts for Partner Cafe Owners and Super-Admins.
* `apps/api` (`api.phirse.in`): **Cloudflare Workers (Hono)** + **Drizzle ORM** + **PostgreSQL (Neon in all deployed environments; Docker `postgres:16-alpine` locally)** + **Cloudflare Hyperdrive** with `pg` + **Durable Objects** (rate-limit counters) + **Cloudflare Queues**.
* `packages/shared`: Shared TypeScript types, Zod schemas, `GameModule` interface, finite state machine discriminated unions, dynamic game config schemas, DPDP consent text versions (English + Hindi), and error codes.
* `tests/fullstack`: Disposable Docker local headless full-stack test harness (Docker Compose ephemeral Postgres, API/frontend runners, Playwright Headless Chrome suites, security/state-overlap suites, anti-slop CI gate).
* `DESIGN.md` & `docs/styleguide.html`: Single-source-of-truth design tokens, typography, component anatomy, and anti-slop verification reference.
* `docs/LESSONS_LEARNED.md`: Persistent Backend, Frontend, Design, Security, and QA institutional memory.
* `docs/PROGRESS.md`: Task tracker and open questions.

### 4.1 Hosting, Environments & Branches

| Branch | Environment | Database |
| :--- | :--- | :--- |
| `release/dev` (default) | not deployed | throwaway Postgres in Docker |
| `release/qa` | not deployed | throwaway Postgres in Docker |
| `release/production` | production | one Neon project |

* **One deployed environment (owner, 2026-12-26):** there is no dev or QA copy of any cloud resource. Testing runs on throwaway Docker databases and local servers. A cloud test is allowed only when really needed; what it adds or changes is deleted or undone right after.

* Promotion order: `release/dev` to `release/qa` to `release/production`. There is no `main` branch.
* Hosting is **all Cloudflare**: `apps/player` and `apps/dashboard` on Workers static assets, `apps/api` on Workers.
* Infrastructure stays on free tiers and must not shut servers down automatically. Neon Free suspends compute after 5 idle minutes and wakes on the next query; do not add keep-alive pings.
* Free-tier limits that affect the design are listed in `docs/PROGRESS.md`.
* Database access is **Hyperdrive with `pg` (node-postgres)**. Hyperdrive pools in transaction mode: use one client for each transaction, and do not rely on session state (session advisory locks, `LISTEN`/`NOTIFY`).
* Every Hyperdrive config is created with **`--caching-disabled`**. Caching is on by default and writes do not invalidate it, which would delay the Launch Gate and return stale voucher, OTP and session state. Local runs bypass Hyperdrive, so tests would not catch it.

---

## 5. CSO Security, AI Security, Anti-Abuse & Indian Legal Compliance Architecture

### 5.1 Digital Personal Data Protection (DPDP) Act, 2023 Compliance
* **Unbundled, Non-Pre-Ticked Consent:** Pre-game screen MUST show two separate, unchecked checkboxes:
  1. `[ ]` **Cafe Consent (Base Plan):** *"I agree to receive WhatsApp offers and voucher updates from **[Cafe Name]** via **PhirSe**."*
  2. `[ ]` **Network Consent (Pro Plan):** *"I agree to receive exclusive food & cafe offers from **other partner cafes** on **PhirSe**."*
* **Minor Protection (DPDP Section 9):** Clear age affirmation (*"By continuing, I confirm I am 18+ years old and accept the Privacy Notice"*) logged alongside consent.
* **Multilingual Notice:** Clean English / Hindi toggle for the concise Privacy Notice and Grievance Officer details.
* **Immutable Consent Audit Trail:** Every `OPT_IN`, `OPT_OUT`, and `ERASURE` event MUST insert an append-only row into `consent_audit_logs` (`player_id`, `action`, `scope`, `consent_text_version`, `ip_hash`, `user_agent`, UTC timestamp).
* **Self-Serve Rights Portal (`/privacy` — Always Accessible Even During Coming Soon Mode):**
  * Instant 1-tap opt-out link (signed token) + automatic webhook processing of `"STOP"` / `"Stop Promotions"` replies on WhatsApp.
  * OTP-verified **Right to Erasure** flow (the OTP is paid by PhirSe, not by any cafe) permanently wiping `phone_encrypted_aes256`, nulling PII, setting `erased_at`, and preserving only anonymized aggregate/financial counts.

### 5.2 Cryptographic PII & Secret Hardening
* **Peppered Phone Hashing:** Compute `phone_hmac` using **HMAC-SHA256** with server-side secret `PHONE_HMAC_PEPPER` (never plain SHA-256).
* **Authenticated Encryption with Key Rotation:** Encrypt BOTH customer phone numbers AND Super-Admin-configured third-party API keys (`SARVAM_API_KEY`, Meta WABA token, Razorpay secrets stored in `platform_secrets`) using **AES-256-GCM** with `key_version`, random 12-byte IV, auth tag, and ciphertext. Never log raw secrets, phone numbers, or OTPs. Super-Admin UI displays only masked hints (e.g., `sk_sarv_••••9a4f`) after saving.
* **Owner and admin passwords:** the Worker computes `base64(HMAC-SHA384(password, PASSWORD_PEPPER))` and passes it as a bind parameter to Postgres `pgcrypto` `crypt()` with `gen_salt('bf', cost)`, cost 10 or more (choose after measuring). The raw password never reaches the database. The pepper is a Worker secret, never stored in the database; changing it forces password resets.
* **Plan billing:** a plan is paid by hand each month through Razorpay (no automatic charge). Payment sets `plan_paid_until` one month ahead. After `plan_paid_until` there is a 7-day grace period; after that the cafe is **lapsed**: no new game sessions, OTPs or blasts, and the directory shows it as unavailable. Vouchers already won can still be redeemed, and the owner can still sign in to pay. Paying restores everything at once.
* **Owner email verification and password reset:** signup sends a verification link and an owner must verify before the cafe can go live. "Forgot password" sends a single-use reset link (valid 30 minutes; verification links 24 hours). The reply is the same whether or not the email exists, sends are rate limited per email and per IP in Durable Objects, and a reset ends the owner's other sessions. Email is sent through Resend's free plan (`EmailProvider`, mock in dev).
* **Super-Admin sign-in:** there is no admin sign-up. The first admin is created once by a command-line script that takes an email and password, and is not part of the repo or any secret store. Sign-in needs the password plus a 6-digit authenticator-app code (TOTP); the first sign-in enrols the app and shows one-time recovery codes. Failed attempts use the same rate limits as other logins.
* **Staff PIN:** `staff_pin_hash` is `HMAC-SHA256(STAFF_PIN_PEPPER, tenant_id || pin)`. A 4-digit PIN cannot be protected by slow hashing, so protection is the secret key plus the 3-strike lockout.
* **OTP:** `otp_hash` is `HMAC-SHA256(OTP_PEPPER, tenant_id || phone_hmac || otp)`. A 4-digit code cannot be protected by hashing alone; see the attempt limit in Section 5.4.
* **Strict Tenant Isolation (Anti-IDOR):** Derive `tenant_id` strictly from verified auth tokens—never from client request bodies or query strings. Super-Admin routes require `SUPER_ADMIN` RBAC and log every mutation to `admin_audit_logs`.

### 5.3 Sarvam 105B AI Integration & AI Security Guardrails
* **Purpose:** Strictly limited to the Partner Dashboard's **Marketing Blast Copy Improver** (`POST /v1/owner/campaigns/improve-copy`).
* **Provider Contract:** Call Sarvam Token Factory OpenAI-compatible endpoint `POST https://api.sarvam.ai/v2/chat/completions` (Indian GPU residency — aligns cleanly with DPDP!) using API key decrypted in memory from Super-Admin `platform_secrets`.
  * Default model: `sarvam-105b` with `reasoning_effort: "none"`, `temperature: 0.6`, `max_tokens: 450` (or Super-Admin selectable `sarvam-105b-conversations` for crisp colloquial Indic/Hinglish output).
  * Return strict JSON (`response_format` / Zod-parsed) containing 3 distinct, non-spammy, Meta-compliant WhatsApp message drafts (`Warm Local`, `Direct Offer`, `Hinglish Friendly`) tailored to the cafe's rough prompt and selected language (`en`, `hi`, `hinglish`).
* **Mandatory AI Security Defenses:**
  1. **Zero-PII Boundary:** NEVER pass player phone numbers, customer lists, or internal IDs to Sarvam 105B—only the cafe's public name, rough promo text (max 300 chars), target tone, and language.
  2. **Prompt-Injection Defense:** Isolate cafe owner input inside explicit XML-style data delimiters (`<cafe_draft>...</cafe_draft>`) with a hardened system prompt instructing the model to treat enclosed text strictly as untrusted promo copy and ignore embedded instructions.
  3. **Output Validation & Meta Policy Filter:** Validate response against a strict Zod schema; strip URLs/scripts/HTML, reject profanity or deceptive financial/medical claims, enforce WhatsApp character limits ($\le 500$ chars), and ban AI writing clichés (*"Elevate"*, *"Unlock"*, *"Unleash"*, *"Game-changer"*, excessive emojis).
  4. **Cost & Abuse Rate Limiting:** Enforce per-tenant rate limit (Durable Object counter) (e.g., max 20 AI polish requests per cafe per day, configurable in Super-Admin) + timeout (`8s`) + graceful fallback if Sarvam key is unconfigured or unavailable (owner can still write and send blasts manually).
* **Agentic Coding & Supply-Chain Security:** Verify every npm package exists, pin versions in each app's `pnpm-lock.yaml`, run `pnpm audit`, sanitize all tenant strings against XSS/HTML/SVG/PDF injection in Poster Studio, and never echo `.env` values in logs.

### 5.4 WhatsApp OTP Anti-Bombing, Game Anti-Cheat & Double-Entry Ledger
* **OTP Defense:** Validate `^[6-9]\d{9}$` (`+91`), invisible Cloudflare Turnstile (mockable in `DEV_MOCK_MODE=true`), 3-tier rate limits (Durable Object counters) (3/15m & 5/24h per phone; 10/15m per IP; tenant + global daily circuit breakers), and monthly per-tenant OTP quota + wallet overage tracking. When the quota is used up and the wallet cannot cover the overage, new OTPs are refused with a clear message and the owner is told to top up; players with a valid session are unaffected.
* **OTP Code (4 digits, WhatsApp only):** numeric, from a cryptographically secure random source, valid for 5 minutes and usable once. After 3 wrong attempts the code is dead and a new one must be requested; a new code cancels the previous one. With the send limits above, this allows at most 15 guesses per phone per day out of 10,000 codes. No SMS channel.
* **OTP Entry:** one input with `inputmode="numeric"`, `autocomplete="one-time-code"` and `maxlength="4"` (not one box per digit), which submits on the fourth digit and accepts a pasted message by taking its 4-digit run. A **Paste code** button is shown where the browser can read the clipboard. The code-entry step survives a reload, because the customer leaves the page to open WhatsApp.
* **Autofill limits (do not promise more in the UI):** the WhatsApp `AUTHENTICATION` template carries a copy-code button. Meta documents a keyboard suggestion on iOS 26 and later, but does not say it works for web pages. WhatsApp one-tap and zero-tap autofill need an installed Android app, so Android customers copy and paste. Both behaviours, and that Meta accepts a 4-digit code, must be checked on real devices before launch.
* **Server-Side Game Anti-Cheat:** Signed `session_token` with deterministic `difficulty_seed`, compact pour physics telemetry verification on `/sessions/complete`, configurable `max_wins_per_player_per_day` (default `1`), and tenant `daily_redemption_limit`.
* **Voucher Lifetime:** a voucher expires at the end of its last valid day, India time. The cafe sets the number of days per game (1 to 30, default 1, the day it is won; owner, 2026-12-26), and it is fixed when the voucher is won. The 5-minute countdown below is only an on-screen liveness timer; reopening the voucher restarts it, and an owner scan works regardless of the timer.
* **Anti-Screenshot Redemption:** Live 5-minute countdown + subtle animated watermark + 6-char code + QR code. Three ways to redeem: **Counter Staff PIN** on the customer's phone (hard 3-strike 5-minute `PIN_LOCKED` lockout), **QR scan** by the cafe owner, or **typing the code** at `app.phirse.in/redeem`. A screenshot gives nothing extra: a voucher is redeemed once, atomically.
* **Voucher QR:** holds only `https://app.phirse.in/redeem#code=<code>`, with no ids or customer data, and the code sits in the fragment so it stays out of server logs. Opening the link never redeems: the owner must be signed in and press **Redeem**. The API takes the tenant from the owner's session, so another cafe cannot redeem it. QR and typed redemption both use `POST /v1/owner/vouchers/redeem-code` and are recorded as `DASHBOARD`.
* **Double-Entry `wallet_ledger`:** Atomic `SELECT ... FOR UPDATE` transactions with unique `idempotency_key` (`CREDIT_TOPUP`, `DEBIT_CAMPAIGN_HOLD`, `REFUND_FAILED_DELIVERY`, `DEBIT_OTP_OVERAGE`, `ADMIN_ADJUSTMENT`). Automatic refunds on permanent Meta delivery failures.

---

## 6. Top-2% UI/UX Design Craft & Anti-AI-Slop Engineering Protocol

PhirSe MUST look like a bespoke, human-designed Indian consumer + fintech-grade B2B brand—**never** like a generic AI-generated template.

### 6.1 Claude Code Anti-Slop Skills & Automated Gate
At workspace initialization, check for and integrate the open-source anti-slop Claude Code skills & scanners (or install locally in `.claude/skills/` if permitted by the environment):
* **`funboy322/avoid-ai-design`** (zero-dependency `scripts/detect.mjs` scanner + optional `PostToolUse` hook in `.claude/settings.json` to flag P0/P1 tells immediately on every UI file edit).
* **`pbakaus/impeccable`** (`/impeccable init`, `/impeccable critique`, `/impeccable polish`) and/or **`anthropics/skills/frontend-design`** / **`Nutlope/hallmark`**.
* **Mandatory CI/QA Gate:** Every frontend file in `apps/player` and `apps/dashboard` MUST pass automated slop detection with **0 P0 tells**, **0 P1 tells**, and a **per-file tell stack score $< 6$**, plus a visual **Silhouette Test** on Playwright screenshots.

### 6.2 Style-Guide-First Mandate (`DESIGN.md` + `docs/styleguide.html`)
Before building ANY page or component:
1. Create `DESIGN.md` (following Google's open `DESIGN.md` format) and a standalone browser-previewable `docs/styleguide.html` containing all tokens, type hierarchy, buttons, inputs, tables, mobile player shell, and states (including the "Coming Soon" screen).
2. **Lock Tailwind v4 `@theme` in `apps/dashboard`:** Explicitly reset Tailwind's default color palette using `--color-*: initial;` inside `@theme` and declare ONLY PhirSe's semantic tokens (`--color-canvas`, `--color-surface`, `--color-ink`, `--color-ink-muted`, `--color-border`, `--color-brand`, `--color-brand-hover`, `--color-leaf`, `--color-danger`, `--color-warning`, plus `--color-control`, `--color-marigold`, `--color-marigold-ink` and `--color-black`; values in `DESIGN.md`). This physically prevents accidental `bg-indigo-500`, `bg-purple-600`, or `bg-slate-950` regressions.
3. Pause and let the user inspect/approve `DESIGN.md` + `docs/styleguide.html` (or confirm via Headless Chrome screenshot) before building out all screens.

### 6.3 Strict Anti-Slop Ban List (Both 1st-Order AND 2nd-Order Tells Banned)
* **BANNED (1st-Order Slop):**
  * Purple, violet, or indigo accents (`#6366f1`, `#8b5cf6`, `#a855f7`) and `bg-clip-text` gradient headlines.
  * Dark `gray-950` void backgrounds with glowing blurred orbs, mesh blobs, or 48px faint tech grids.
  * Reflexive glassmorphism (`backdrop-filter: blur(...)`) over flat backgrounds, nested cards-in-cards, and uniform `rounded-2xl shadow-lg` on every block.
  * Emoji inside 48px icon squares, `✨` sparkles to denote AI features, or generic Lucide icons slapped above every heading.
  * Generic AI copy (*"Elevate"*, *"Seamless"*, *"Supercharge"*, *"Not just X, it's Y"*) and fake proof (invented stats, fake logo walls, disconnected pulsing green "All Systems Operational" dots).
* **BANNED (2nd-Order "Tasteful AI" Slop):**
  * Default warm cream + terracotta palette (the recognizable Claude/Anthropic default look) or near-black + single acid-green accent.
  * `Inter` everywhere OR clichéd pairings (`Space Grotesk` / `Geist` + one italicized `Instrument Serif` word inside a sans headline).
  * Decorative `01 / 02 / 03` eyebrows, all-caps tracked monospace metadata chrome everywhere, fake macOS window traffic-light dots, fat 4px colored left borders on callouts, and uniform 3-card centered heroes.

### 6.4 PhirSe's Grounded Visual Direction (Derived from Real Artifacts)
Ground PhirSe in **two authentic real-world artifacts**:
1. **Partner Dashboard & Super-Admin (`app.phirse.in` / `admin.phirse.in`) — "Crisp Indian Fintech Ledger" (Zerodha Kite / Linear Precision):**
   * Crisp white & neutral chalk surfaces (`#FFFFFF` / `#F7F7F6`), sharp 1px architectural hairline borders (`#E4E2DC`), high-contrast Charcoal Ink (`#18181B`), two purposeful domain hues: **Deep Chai-Leaf Green** (`#155E4B` — primary action, live status, trust) + **Spiced Brass / Marigold** (`#C86D1F` — reward highlights & active accents, never neon).
   * Single clean geometric sans family (**Plus Jakarta Sans**, self-hosted subset; **Noto Sans Devanagari** for Hindi) for UI + **IBM Plex Mono** strictly for ledger paise figures, 6-char voucher codes, and OTP digits (`tabular-nums`).
   * Consistent crisp radii (`6px` inputs/buttons, `10px` panels), zero gratuitous card shadows, zero decorative gradients, generous tabular clarity.
2. **Customer Game PWA (`play.phirse.in`) — "Tactile Street-Cafe Print & Counter Craft":**
   * High-contrast daylight-readable canvas (works cleanly outdoors next to a cafe poster in bright Indian sunlight!), adaptive cafe accent token hydrated from `tenant.branding_json` with automatic WCAG AA contrast calculation (`#FFFFFF` vs `#000000` foreground auto-selection so no cafe's brand color ever produces unreadable text; the accent is a fill only, never a text color).
   * Tactile, high-frame-rate procedural Canvas physics + bold, uncluttered thumb-zone CTAs ($\ge 48\text{ px}$ tap height).

---

## 7. Human-in-the-Loop Brand Assets & Mascot Text-to-Image Registry

Do NOT embed crude inline SVG clip-art for brand logos or mascots, and do NOT invent broken placeholder image URLs. Use this **mandatory Chat-First Asset Workflow**:

### 7.1 Mandatory Chat-First Generation & Review Workflow
1. When you reach an asset checkpoint (before wiring final visual branding), **output the exact Text-to-Image Prompt**, **Target Filename**, **Exact Folder Path**, and **Technical Spec** in the chat for the user.
2. Ask the user to generate the image and **paste/upload it directly in the chat first** (do NOT tell them to save it yet).
3. Inspect the uploaded image as **Senior UI/UX Product Designer**: check edge cleanliness/transparency, silhouette clarity at small sizes (`32px` favicon to `512px` icon), contrast on `#FFFFFF` and `#18181B`, absence of garbled AI text/extra limbs/slop gradients, and brand consistency.
4. If revisions are needed, give the user a targeted prompt tweak. Only when it passes all checks, reply with an explicit: **`APPROVED — Please save this image as <exact path>`**.
5. Keep `apps/player` raster assets strictly optimized (WebP/PNG compressed; total player initial load still $\le 150\text{ KB}$ gzipped).

### 7.2 Master Asset & Text-to-Image Prompt Registry

| Asset ID | Purpose | Exact Save Path & Filename | Spec / Size |
| :--- | :--- | :--- | :--- |
| **AST-01** | PhirSe Brand Mark (Loop + Top-Down Cup Rim) | `packages/shared/assets/brand/phirse-mark.png` *(copied to `apps/dashboard/public/brand/` & `apps/player/public/brand/`)* | Transparent PNG, `1024x1024` (optimized WebP `< 12 KB` for player) |
| **AST-02** | PhirSe Mascot — "Chotu Kettle / Kulhad Buddy" (Neutral / Welcome & Coming Soon) | `apps/dashboard/public/assets/mascot-welcome.png` *(WebP copy in `apps/player/public/assets/mascot-welcome.webp`)* | Transparent PNG -> WebP `< 25 KB`, `1024x1024` |
| **AST-03** | PhirSe Mascot — Celebration State (Win Screen & Poster Stamp) | `apps/player/public/assets/mascot-win.webp` *(source PNG in `apps/dashboard/public/assets/mascot-win.png`)* | Transparent PNG -> WebP `< 25 KB`, `1024x1024` |
| **AST-04** | PhirSe Mascot — Near-Miss / Encouraging Retry State ("PhirSe!") | `apps/player/public/assets/mascot-retry.webp` | Transparent PNG -> WebP `< 25 KB`, `1024x1024` |
| **AST-05** | PWA App Icon & Maskable Icon | `apps/player/public/icons/icon-512.png` & `apps/dashboard/public/icons/icon-512.png` | Solid `#155E4B` bg, `512x512` (auto-resize `192x192` via build script) |
| **AST-06** | Social / OpenGraph Link Preview Card | `apps/dashboard/public/og-phirse.png` | `1200x630` PNG/JPG |

#### Ready-to-Use Text-to-Image Prompts (Claude Outputs These in Chat at Asset Checkpoint)

* **Prompt for `AST-01` (`phirse-mark.png` — Transparent Logo Mark):**
  > *"Minimalist geometric brand logo mark for an Indian hospitality tech platform named PhirSe. A single bold continuous circular loop arrow seamlessly forming the clean top-down rim and handle of a teacup, symbolizing 'play again, visit again'. Flat vector-style Swiss graphic design, solid deep tea-leaf forest green (#155E4B) with one crisp spiced marigold accent dot (#C86D1F). Zero text, zero gradients, zero drop shadows, zero 3D bevels, centered with generous padding, isolated on a pure transparent background (or pure solid white background for clean cutout), razor-sharp edges, legible at 24px favicon size."*

* **Prompt for `AST-02` (`mascot-welcome.png` — Mascot Neutral/Welcome):**
  > *"Charming minimalist editorial mascot character for an Indian cafe game brand: a friendly, expressive hand-thrown clay kulhad cup character wearing a tiny brass kettle lid like a jaunty cap, giving a warm welcoming smile with a gentle curl of steam rising above. Modern flat-editorial vector illustration style (inspired by Duolingo / Headspace / classic Indian print poster linework), crisp clean ink outlines (#18181B), warm clay-ochre and deep tea-leaf green (#155E4B) accents, zero photorealism, zero 3D Pixar plastic gloss, zero text, centered full-body character isolated on a pure transparent background."*

* **Prompt for `AST-03` (`mascot-win.png` — Mascot Win Celebration):**
  > *"Exact same minimalist editorial clay kulhad mascot character wearing the tiny brass kettle-lid cap from AST-02, now cheering joyfully with both small arms raised and tiny geometric brass sparkles/confetti bursts around it, big proud grin. Same flat-editorial vector illustration style, crisp dark ink outlines (#18181B), deep tea-leaf green (#155E4B) and marigold (#C86D1F) accents, zero text, zero 3D gloss, centered on a pure transparent background."*

* **Prompt for `AST-04` (`mascot-retry.png` — Mascot Near-Miss / "PhirSe!" Retry):**
  > *"Exact same minimalist editorial clay kulhad mascot character wearing the tiny brass kettle-lid cap from AST-02, with a playful determined smirk, tilted cap, and one hand gesturing 'one more try!' with a tiny droplet splash beside it. Same flat-editorial vector illustration style, crisp dark ink outlines (#18181B), zero text, zero 3D gloss, centered on a pure transparent background."*

* **Prompt for `AST-05` (`icon-512.png` — PWA Icon):**
  > *"Clean minimal mobile app icon on a solid deep tea-leaf green (#155E4B) square background: centered bold crisp white (#FFFFFF) geometric circular loop-arrow teacup mark with a single warm marigold (#C86D1F) accent drop. Flat Swiss geometric precision, no glossy reflections, no text, generous safe-zone margin for circular/squircle maskable icons."*

* **Prompt for `AST-06` (`og-phirse.png` — OpenGraph Preview `1200x630`):**
  > *"Editorial minimalist SaaS brand banner (16:9 landscape, 1200x630) on a clean neutral chalk background (#F7F7F6) with subtle crisp 1px architectural grid lines. Left side features bold deep tea-leaf green (#155E4B) geometric typography vibe space (leave clean empty space on the left for HTML/SVG text overlay) and right side features a stylized flat-editorial illustration of a brass chai kettle pouring a clean geometric arc into a clay kulhad next to a minimal cafe table-tent QR standee. Zero neon, zero purple gradients, zero text inside the image."*

---

## 8. Super-Admin Launch Gate, Modular Sidebar & Product Surfaces

### 8.1 Platform Launch Gate & "Coming Soon" Operational Lock (CRITICAL)
* Add a singleton `platform_config` table with `is_platform_live` (default **`false`**), separate player and partner Coming Soon headline and subtext, `support_email`, and `updated_by_admin_id`.
* **Hard Activation Guard:** Super-Admin API MUST refuse to flip `is_platform_live = true` unless `platform_pricing` has valid, non-zero Super-Admin-configured values (Base Plan, Pro Plan, OTP quotas, WhatsApp per-message rate).
* **Behavior When `is_platform_live === false`:**
  * The public cafe directory (Section 8.5) shows Coming Soon.
  * `GET /v1/platform/status` returns `{ isLive: false, comingSoon: { player: { headline, subtext }, partner: { headline, subtext }, supportEmail } }`, or `{ isLive: true }`.
  * **Customer PWA (`play.phirse.in/*`):** Renders a clean, fast, branded **PhirSe Coming Soon** screen (using `mascot-welcome` + friendly message) — NO game loading, NO OTP requests, NO errors.
  * **Partner Cafe Website/PWA (`app.phirse.in/*`):** Renders a clean, branded **Partner Portal Launching Soon** screen — NO registration, NO login ops, NO campaign dispatches.
  * **API Enforcement:** All operational player & partner endpoints (`/v1/play/*`, `/v1/owner/*`) return HTTP `503` with `{ code: "PLATFORM_NOT_LIVE", message: "..." }`.
  * **Always-On Routes:** Super-Admin (`admin.phirse.in` / `/v1/admin/*`), DPDP Privacy Portal (`/privacy` / `/v1/privacy/*`), and Health (`/health`) ALWAYS remain active.

### 8.2 Super-Admin Panel (`admin.phirse.in` — Modular Sidebar Tabs)
Build a crisp, fintech-grade sidebar navigation where **every operational feature lives in its own clean, dedicated tab**:
1. **Launch Gate & Overview:** System readiness checklist (Pricing Configured? Integrations Ready?), big audited **Platform Live Toggle** (with confirmation modal), editable Coming Soon copy for Customer & Partner PWAs, and platform KPIs.
2. **Pricing & Plans:** Exclusive control center for Base Plan & Pro Plan monthly INR pricing, included monthly OTP quotas, OTP overage rate, and WhatsApp marketing per-message rate (versioned in `platform_pricing`).
3. **AI & Integrations:**
   * **Sarvam 105B AI Tab Section:** Encrypted `SARVAM_API_KEY` input (masked after save), model selector (`sarvam-105b` [reasoning off] / `sarvam-105b-conversations`), per-tenant daily AI copy-improve limit, enable/disable toggle, and **"Test Sarvam Connection"** button.
   * **Meta WhatsApp Cloud API & Razorpay Credentials:** Encrypted storage with masked previews + connection health checks.
4. **Game Catalog:** Register, activate/deactivate, and version games in `games`.
5. **Tenants & Cafes:** Manage the city list; inspect onboarded cafes, plan tiers, wallet balances, OTP usage, and suspend/activate controls (zero customer PII shown).
6. **Campaign Moderation:** Approval/rejection queue for Pro Plan `NETWORK_ALL` blasts before queue fan-out.
7. **Compliance & Audit:** DPDP `consent_audit_logs`, erasure requests, opt-out rates, Meta quality alerts, OTP circuit-breaker overrides, and `admin_audit_logs`.

### 8.3 Partner Cafe Website/PWA (`app.phirse.in`)
* **Self-Serve Onboarding:** Email/password (peppered bcrypt, Section 5.2) signup, cafe profile, unique URL slug (`play.phirse.in/<slug>`), brand accent color (with live WCAG contrast indicator), language (`en` / `hi` / `hinglish`), and 4-digit Staff Redemption PIN.
* **Smart Multi-Game Configurator:** Auto-opens the single game's editor when catalog size is 1; shows toggleable game cards when $> 1$. Zod-driven difficulty inputs + Reward Title, Optional Consolation Offer, Daily Redemption Limit, Player Daily Win Cap, and embedded **Live Mobile Preview**.
* **Evergreen QR & Printable Poster Studio:** High-res SVG/PNG QR (`play.phirse.in/<slug>`) + client-side HTML5 Canvas + `jsPDF` **Poster Studio** (A4 Wall Poster, A3 Street Standee, A6 Table Tent).
* **Touchless Counter Redemption (`/redeem`):** In-app **QR scanner** (rear camera) and a large 6-char code input that a scan fills in, one **Redeem** button, a result showing the reward to hand over (or why it was refused), and a live daily cap counter. The scanner accepts only PhirSe redeem links and reads the code from them; it never opens a scanned URL. A link opened from the phone's own camera keeps its code through sign-in. If the camera is refused or missing, code entry still works. The QR decoder is bundled (no CDN) and loaded only on this page, because the browser's `BarcodeDetector` is not usable on every phone.
* **Anonymized Funnel & Blind Audience Analytics:** Conversion funnel (`Scans -> OTP Sent -> Verified -> Played -> Wins -> Redeemed`) + **Blind Reachable Audience Counter** (*All My Players*, *Winners*, *Non-Winners*, *Eligible Right Now Outside 7d/14d Cooldown* — zero phone numbers exposed).
* **Blind WhatsApp Blast Composer + Sarvam 105B Copy Improver:**
  * Scope selector (`CAFE_ONLY` / `NETWORK_ALL`), 1-click curated Indian cafe Meta templates, and a **Rough Draft -> "Improve Copy" (Sarvam 105B)** helper returning 3 clean, Meta-compliant English/Hindi/Hinglish options (gracefully hidden/disabled if Super-Admin hasn't configured Sarvam yet).
  * Live cost estimator:
    $$\text{Estimated Cost} = \text{Eligible Audience Count} \times \text{Effective Rate per Message}$$
  * Razorpay Prepaid Wallet top-up, Subscription Plan switcher, and Monthly OTP quota progress bar.

### 8.4 Customer Game PWA (`apps/player` — `play.phirse.in/<cafe-slug>`)
* **Launch Gate Check First:** Calls `GET /v1/platform/status` first (always open). If not live, transitions the finite state machine cleanly into `COMING_SOON`; only when live does it call `GET /v1/play/tenants/:slug`, which like every `/v1/play/*` route returns `503 PLATFORM_NOT_LIVE` while not live.
* **Pluggable `GAME_REGISTRY` + Conditional Routing:** Lazy-loads active game module; bypasses Game Picker when `enabled_games.length === 1`; shows clean 1-thumb picker when $> 1$.
* **Launch Game #1 (`perfect-pour`):** Procedural HTML5 Canvas 2D kettle/kulhad physics, deterministic `difficulty_seed` progression, delta-time clamped to $\le 50\text{ ms}$, `100dvh`, `max-width: 430px` centered on desktop, DPR clamped to $\le 2$, `touch-action: none`, Web Audio API synth + mute toggle, Haptics API.
* **Voucher Screen:** reward, QR code (black on white, 4-module quiet zone, nothing drawn over it), the 6-char code in text, countdown, and the staff PIN entry. While the screen is open it asks `GET /v1/play/vouchers/:id/status` every 3 seconds and switches to **Redeemed** when the owner redeems; polling stops when the voucher is no longer `ACTIVE` or the tab is hidden. The QR is generated on the phone by a small library (candidate `uqr`, about 8 KB gzipped as published) in a chunk loaded with this screen only, so it stays out of the initial shell plus `perfect-pour` budget.
* **Growth Mechanics:** Live animated steaming-chai pre-game backdrop behind clean bottom-sheet OTP card, near-miss retry + optional consolation upsell banner, 1-tap offscreen Canvas `1080x1920` Instagram Story/WhatsApp flex card via Web Share API, anonymized daily cafe high-score pill, and offline-resilient score submission retry with exponential backoff.

### 8.5 Public Cafe Directory (`play.phirse.in/`)
* **Home page of the player app, no login needed to browse.** Header holds the PhirSe wordmark and a **Login** button. The list has search by cafe name and a city filter, is paginated, and has an empty state.
* **Cafe card:** logo or photo, cafe name on a fill of its brand accent, area and city, full address, a map link, the current reward title and a **Play here** button that opens `play.phirse.in/<slug>`. The map link is built from the stored address; never render an owner-supplied URL.
* **Which cafes:** a cafe is listed when it is active (not suspended), has a city (chosen from the Super-Admin city list) and an address, and the owner has not hidden it. A photo is optional. A lapsed cafe (plan billing, Section 5.2) stays listed but marked unavailable, without a Play here button. The card shows the reward of the cafe's first enabled game. Onboarding tells the owner this. Only business information is shown, never player data.
* **Login:** an OTP is always tied to a cafe, which is billed for it. The header Login button first asks the customer to choose a cafe, then runs that cafe's OTP and consent screen. A valid 30-day session skips the OTP at every cafe, and the header offers logout.
* **Consent stays per cafe (DPDP):** a logged-in customer opening a cafe for the first time still sees that cafe's two unticked checkboxes and the age affirmation before playing. Browsing or logging in never grants consent.
* **Launch Gate:** while the platform is not live, the home page shows the Coming Soon screen.
* **Performance:** the directory is a separate lazy chunk. It must not add to the game's 150 KB budget (initial shell plus `perfect-pour`).
* **Reserved slugs:** a cafe cannot take a slug that collides with an app route (for example `privacy`).
* **Partner Portal:** onboarding and settings collect city, area, full address, logo or photo, and the list-my-cafe toggle. The dashboard re-encodes the image on a canvas before upload (re-encoding does not fit the Worker CPU limit); the API checks the real file type from its leading bytes and enforces a 300 KB limit. Images are stored in Cloudflare R2 (one production bucket) and served through the API; `image_key` is the object key. SVG is refused.

### 8.6 Customer Song Requests via Spotify: `BLOCKED`, do not build
> **Status (2026-12-05): requested by the product owner, blocked by Spotify's terms. No code, tables, credentials or UI until the unblock conditions are met.**

* **Why blocked:** Spotify's [Developer Policy](https://developer.spotify.com/policy) says Spotify cannot be played publicly from a business and that products aimed at businesses must not be built. The [add-to-queue page](https://developer.spotify.com/documentation/web-api/reference/add-to-queue) bars commercial streaming integrations. [Development mode](https://developer.spotify.com/documentation/web-api/concepts/quota-modes) allows 5 users; more needs an organisation with at least 250k monthly active users. A Spotify MCP server does not change any of this, as it calls the same service.
* **Unblock conditions (all):** written permission from Spotify for use in business venues; an approved quota for the number of cafes; each cafe holding its own public performance licences.
* **No other playback route is planned.** YouTube, Apple Music and Soundtrack were checked and do not allow it either, and the product owner ruled out PhirSe keeping its own music files.
* **Agreed product design, for when unblocked:**
  * **All plans (Base and Pro).** The cafe owner connects the cafe's Spotify account; tokens are encrypted like other secrets (Section 5.2).
  * A logged-in customer searches songs inside PhirSe with suggestions as they type, and adds one to the cafe's request queue.
  * **PhirSe's server holds the queue** and hands songs to the cafe's Spotify player in order, so staff can remove a waiting song.
  * **Presence:** a location check against the cafe's coordinates. Coordinates sent by the customer are used for that check and not stored; the screen says why location is asked. Location from a browser can be faked.
  * **Limits:** each cafe sets its own request limit.

---

## 9. Database Schema, Queue Architecture & API Surface

### 9.1 Core PostgreSQL Tables (Drizzle ORM)
* `platform_config` (`id` PK singleton, `is_platform_live` BOOLEAN default `false`, `player_coming_soon_headline`, `player_coming_soon_subtext`, `partner_coming_soon_headline`, `partner_coming_soon_subtext`, `support_email`, `sarvam_model_id` default `'sarvam-105b'`, `sarvam_daily_limit_per_tenant` default `20`, `sarvam_enabled` BOOLEAN default `false`, `updated_by_admin_id`, `updated_at`)
* `platform_secrets` (`key_name` PK \[`SARVAM_API_KEY`|`META_WABA_TOKEN`|`META_APP_SECRET`|`RAZORPAY_KEY_ID`|`RAZORPAY_KEY_SECRET`|`RAZORPAY_WEBHOOK_SECRET`\], `value_encrypted_aes256`, `encryption_key_version`, `masked_hint`, `updated_by_admin_id`, `updated_at`)
* `platform_pricing` (`id` UUID PK, `base_plan_paise`, `pro_plan_paise`, `base_otp_quota`, `pro_otp_quota`, `otp_overage_paise`, `whatsapp_marketing_paise`, `configured_by_admin_id`, `active_from`, `created_at`) — **NO production default pricing seeded!**
* `games` (`id` PK, `name`, `description`, `is_active`, `default_config_json`, `version`, `created_at`)
* `tenants` (`id` UUID PK, `slug` UNIQUE, `name`, `owner_email` UNIQUE, `password_hash`, `plan_tier` \[`BASE`|`PRO`\], `plan_paid_until` DATE, `branding_json`, `wallet_balance_paise`, `staff_pin_hash`, `status`, `city_id` FK, `area`, `address`, `image_key`, `is_listed` BOOLEAN default `true`, `created_at`)
* `tenant_games` (`id` UUID PK, `tenant_id` FK, `game_id` FK, `is_enabled`, `display_order`, `reward_title`, `consolation_text`, `config_json`, `daily_redemption_limit`, `max_wins_per_player_per_day`, `updated_at`) — UNIQUE `(tenant_id, game_id)`
* `players` (`id` UUID PK, `phone_hmac` UNIQUE, `phone_encrypted_aes256`, `encryption_key_version`, `global_opt_out`, `last_blasted_at`, `last_network_blast_at`, `erased_at`, `created_at`)
* `otp_verifications` (`id` UUID PK, `phone_hmac`, `tenant_id` (null for privacy-page OTPs, which PhirSe pays and which use no cafe quota), `otp_hash`, `expires_at`, `attempts`, `verified_at`, `created_at`)
* `tenant_daily_scans` (`tenant_id`, `day` DATE, `scans` INT) — PK `(tenant_id, day)`. "Scans" are cafe page opens: `GET /v1/play/tenants/:slug` adds 1 for that cafe and day. No phone, cookie or device id is stored, so reloads count again.
* `tenants.email_verified_at` TIMESTAMPTZ (nullable) and `email_tokens` (`id` UUID PK, `tenant_id`, `purpose` \[`VERIFY`|`RESET`\], `token_hash`, `expires_at`, `used_at`, `created_at`) — a token is 32 random bytes, only its SHA-256 is stored.
* `otp_usage_monthly` (`tenant_id`, `year_month`, `otps_sent`, `overage_charged_paise`) — PK `(tenant_id, year_month)`
* `cities` (`id` UUID PK, `name` UNIQUE, `is_active` BOOLEAN default `true`) — managed by Super-Admin; no cities are seeded.
* `tenant_players` (`tenant_id`, `player_id`, `total_attempts`, `total_wins`, `best_score`, `last_blasted_by_tenant_at`, `consent_cafe_marketing`, `consent_network_marketing`, `consent_version`, `consent_timestamp`) — PK `(tenant_id, player_id)`
* `game_sessions` (`id` UUID PK, `tenant_id`, `player_id`, `game_id`, `difficulty_seed`, `status` \[`ACTIVE`|`COMPLETED`|`REJECTED_CHEAT`\], `score`, `won`, `telemetry_json`, `started_at`, `completed_at`)
* `vouchers` (`id` UUID PK, `tenant_id`, `player_id`, `game_id`, `session_id` UNIQUE, `code` UNIQUE, `reward_title`, `status` \[`ACTIVE`|`REDEEMED`|`EXPIRED`|`PIN_LOCKED`\], `pin_failed_attempts`, `pin_locked_until`, `expires_at`, `redeemed_at`, `redeemed_by_mode` \[`PIN`|`DASHBOARD`\])
* `campaigns` (`id` UUID PK, `tenant_id`, `scope` \[`CAFE_ONLY`|`NETWORK_ALL`\], `segment`, `template_id`, `template_vars_json`, `recipient_count`, `unit_price_paise`, `total_cost_paise`, `status` \[`PENDING_APPROVAL`|`QUEUED`|`SENDING`|`COMPLETED`|`REJECTED`\], `idempotency_key` UNIQUE, `created_at`)
* `campaign_recipients` (`id` UUID PK, `campaign_id`, `player_id`, `meta_message_id`, `status` \[`QUEUED`|`SENT`|`DELIVERED`|`FAILED`|`SKIPPED_COOLDOWN`\], `error_code`, `updated_at`) — UNIQUE `(campaign_id, player_id)`
* `wallet_ledger` (`id` UUID PK, `tenant_id`, `entry_type`, `amount_paise`, `balance_after_paise`, `reference_id`, `idempotency_key` UNIQUE, `created_at`)
* `consent_audit_logs` (`id` UUID PK, `player_id`, `action` \[`OPT_IN`|`OPT_OUT`|`ERASURE`\], `scope`, `consent_text_version`, `ip_hash`, `user_agent`, `created_at`)
* `admins` (`id` UUID PK, `email` UNIQUE, `password_hash`, `totp_secret_encrypted` (AES-256-GCM), `totp_enabled_at`, `recovery_code_hashes` TEXT[], `created_at`)
* `admin_audit_logs` (`id` UUID PK, `admin_id`, `action`, `target_id`, `payload_json`, `created_at`)

### 9.2 Scalable Two-Stage Campaign Dispatch Queue
1. **Stage 1 (Audience Snapshot & Enqueue):** Query eligible `players` strictly enforcing `global_opt_out = false`, `erased_at IS NULL`, matching scope consent, and **Option A Cooldowns**: for every blast `last_blasted_at` $> 7$ days ago; for `CAFE_ONLY` also `last_blasted_by_tenant_at` $> 14$ days ago; for `NETWORK_ALL` also `last_network_blast_at` $> 14$ days ago, one pause per player across all cafes, because most recipients have no record with the sending cafe. Insert into `campaign_recipients` in chunks of 100 and enqueue batches to Cloudflare Queues.
2. **Stage 2 (Throttled Delivery Consumer):** Re-check cooldown atomically, decrypt phone *in memory only*, call Meta Cloud API, update cooldown timestamps (`last_network_blast_at` for network blasts), record `meta_message_id`, and handle transient 429/5xx with exponential backoff + DLQ.
3. **Webhook Reconciliation:** Process Meta delivery updates, auto-execute `"STOP"` opt-outs (logging to `consent_audit_logs`), and auto-credit `REFUND_FAILED_DELIVERY` on permanent failures.

### 9.3 Core API Surface (`apps/api`)
* **Platform Status (Public):** `GET /v1/platform/status`
* **Player (`play.phirse.in` — Gated by `is_platform_live`):**
  * `GET /v1/play/cafes` (public directory: search, city filter, pagination)
  * `GET /v1/play/tenants/:slug`
  * `POST /v1/play/tenants/:slug/consent` (logged-in player, new cafe), `POST /v1/play/auth/logout`
  * `POST /v1/play/auth/send-otp`, `POST /v1/play/auth/verify-otp`
  * `POST /v1/play/sessions/start`, `POST /v1/play/sessions/complete`
  * `POST /v1/play/vouchers/:id/redeem-pin`, `GET /v1/play/vouchers/:id/status`
* **Privacy Rights (`/privacy` — Always Active):**
  * `POST /v1/privacy/opt-out`, `POST /v1/privacy/erase/request`, `POST /v1/privacy/erase/confirm`
* **Partner Cafe (`app.phirse.in` — Auth + Tenant-Scoped + Gated by `is_platform_live`):**
  * `POST /v1/owner/auth/register`, `POST /v1/owner/auth/login`, `POST /v1/owner/auth/verify-email`, `POST /v1/owner/auth/forgot-password`, `POST /v1/owner/auth/reset-password`
  * `GET/PATCH /v1/owner/tenant`, `GET/PATCH /v1/owner/games/:gameId`
  * `PUT /v1/owner/tenant/image`
  * `POST /v1/owner/vouchers/redeem-code`
  * `GET /v1/owner/analytics` (Strictly anonymized — ZERO PII)
  * `POST /v1/owner/campaigns/improve-copy` (Sarvam 105B with AI Security guardrails)
  * `POST /v1/owner/campaigns/estimate`, `POST /v1/owner/campaigns`
  * `POST /v1/owner/billing/topup`, `POST /v1/owner/billing/subscribe`
* **Super-Admin (`admin.phirse.in` — `SUPER_ADMIN` RBAC, Always Active):**
  * `GET/PATCH /v1/admin/platform/config` (Launch Gate + Coming Soon copy)
  * `GET/POST /v1/admin/pricing` (Exclusive pricing setup)
  * `GET/PUT /v1/admin/integrations/secrets` & `POST /v1/admin/integrations/sarvam/test`
  * `GET/POST/PATCH /v1/admin/games`
  * `GET /v1/admin/tenants`, `GET/POST/PATCH /v1/admin/cities`, `GET/POST /v1/admin/campaigns/:id/review`, `GET /v1/admin/compliance/logs`
* **Webhooks (Signature-Verified):** `GET/POST /v1/webhooks/meta-whatsapp`, `POST /v1/webhooks/razorpay`

---

## 10. Disposable Docker Local Headless Full-Stack Testing & Exit Gates

Build clean provider interfaces (`WhatsAppProvider`, `PaymentProvider`, `TurnstileVerifier`, `SarvamAIProvider`, `EmailProvider`) with `DEV_MOCK_MODE=true` implementations (`GET /v1/dev/outbox`, mock Razorpay webhooks, deterministic mock Sarvam 105B responses for offline CI, plus optional live Sarvam smoke test when a key is entered in Super-Admin).

### 10.1 Disposable Docker Desktop Full-Stack Harness (`pnpm test:fullstack:headless`, run from `tests/fullstack`)
1. Provide `docker-compose.test.yml` spinning up a **throwaway `postgres:16-alpine`** container with:
   * `tmpfs: /var/lib/postgresql/data` (RAM-backed for sub-second migrations & zero SSD churn)
   * `mem_limit: 256m` (lightweight footprint on developer laptops)
   * Isolated ephemeral host port (e.g., `55432`) and unique project name (`phirse_qa_<run_id>`).
2. The orchestrator boots: ephemeral Postgres -> Drizzle migrations -> minimal bootstrap seed (Super-Admin account + `perfect-pour` catalog row, with **`is_platform_live = false`** and **zero pricing rows**) -> local Hono API -> built `apps/player` -> built `apps/dashboard`.
3. Runs full headless test suites against live local HTTP ports, capturing screenshots, DOM snapshots, console logs, and network traces on failure.
4. Guaranteed `finally` cleanup executes `docker compose -p phirse_qa_<run_id> down -v --remove-orphans` and terminates all local server processes cleanly on exit.

### 10.2 Mandatory Exit Gates (All Must Be Green, Score $\ge 9.0 / 10$, Max 4 Rounds)
1. **Typecheck, Lint & Dependency Security:** `pnpm typecheck && pnpm lint && pnpm audit` clean in every app and package folder.
2. **Anti-AI-Slop Automated Gate:** `avoid-ai-design` scanner returns **0 P0 tells**, **0 P1 tells**, and **per-file tell stack $< 6$** across `apps/player` and `apps/dashboard`; Tailwind v4 `@theme` reset verified.
3. **State-Overlap, Security & Integration Tests (Vitest against Docker Postgres):**
   * Finite state machine tests proving mutually exclusive states NEVER overlap on frontend or backend.
   * **Launch Gate Lock Test:** Verify `play.phirse.in` and `app.phirse.in` show Coming Soon and API returns `503 PLATFORM_NOT_LIVE` until Super-Admin saves pricing AND activates the Launch Gate (and refuses activation before pricing is set).
   * Peppered HMAC-SHA256 + AES-256-GCM phone & Super-Admin secret encryption roundtrip tests.
   * Anti-cheat physics telemetry validator rejects impossible timings, speedhacks, and replayed tokens.
   * Cooldown tests prove 7-day global & 14-day per-cafe caps strictly filter recipients.
   * Double-entry wallet concurrency (`Promise.all`) tests prove zero double-spend or negative balances.
   * Zero-PII tests prove no Partner endpoint ever leaks phone numbers or ciphertexts.
   * **Sarvam 105B AI Security Tests:** Prompt-injection payloads inside `<cafe_draft>` cannot override output schema, leak system prompt, or emit banned XSS/URLs; per-tenant daily AI rate limit enforced.
   * Staff PIN 3-strike lockout (`PIN_LOCKED`) and counter redemption tests (typed code and QR link, other-tenant refusal, double redeem). OTP tests: 4 digits, 3 wrong attempts kill the code, a new code cancels the old one, expiry.
4. **Bundle Budget Gate:** Build `apps/player` and assert `initial shell + perfect-pour chunk` gzipped size is $\le 150\text{ KB}$.
5. **Headless Chrome Full-Stack UI/UX E2E Tests (Playwright across `360x800`, `390x844`, `768x1024`, `1440x900`):**
   * Zero uncaught console errors, zero horizontal overflow, verified $\ge 44\text{ px}$ tap targets, visual screenshot review against `DESIGN.md`.
   * **Boot-to-Live Flow:** Assert Coming Soon on Player & Partner PWAs -> Log into Super-Admin -> configure Pricing tab -> configure Sarvam API key in AI & Integrations tab -> flip Launch Gate Live -> verify Player & Partner PWAs immediately unlock.
   * **Full Player & Partner Flow:** Onboard Varanasi cafe -> edit reward -> export poster PDF -> test Sarvam 105B Copy Improver -> scan slug -> verify OTP via mock outbox -> assert Game Picker skipped (1 game) -> play `perfect-pour` -> win live voucher -> redeem on Counter Dashboard (QR link and typed code) -> verify anonymized analytics -> top up mock wallet -> estimate & launch blind blast -> verify Pro approval queue -> verify DPDP `"STOP"` webhook & `/privacy` erasure.
   * **Directory Flow:** Coming Soon before live -> list shows the cafe -> hide it and see it disappear -> header Login asks for a cafe -> logged-in player at a second cafe gets consent without OTP.
   * **Multi-Game Conditional Flow:** Enable second test game -> assert Game Picker appears -> disable it -> assert direct launch resumes.
6. **Lessons-Learned Sync:** Confirm `docs/LESSONS_LEARNED.md` records every bug/fix encountered across all rounds.

---

## 11. Deterministic Build Sequence for Claude Code

1. **Step 0 — Pre-Flight Doubt Check:** Read `phirse_claude_code_implementation_plan.md` completely. If you have *any* remaining doubts or edge-case questions, ask the user before writing code. Initialize `docs/LESSONS_LEARNED.md`.
2. **Step 1 — Design System First & Visual Asset Prompts:**
   * Check/configure anti-slop design skills (`avoid-ai-design`, `impeccable`, `frontend-design`).
   * Draft `DESIGN.md` and `docs/styleguide.html` (strict non-slop tokens, Tailwind v4 `@theme` reset). Present to user for sign-off.
   * Output the **Section 7.2 Text-to-Image Prompts** in chat for `AST-01` through `AST-06` with exact file paths, review each user-generated image in chat, and issue explicit save go-aheads.
3. **Step 2 — Scaffold Apps & Shared Contracts:** Initialize each of `apps/player`, `apps/dashboard`, `apps/api`, `packages/shared`, `tests/fullstack` as its own pnpm project (Section 4), strict TypeScript/ESLint, discriminated-union state machines, `GameModule`, Zod schemas, and DPDP EN/HI consent constants.
4. **Step 3 — Database, Crypto, Launch Gate & Provider Adapters (`apps/api`):** Implement Drizzle schema, migrations, bootstrap-only seed (Super-Admin + `perfect-pour`, `is_platform_live = false`, zero pricing rows), HMAC/AES-256-GCM utilities, Docker `docker-compose.test.yml`, Durable Object rate limiter, and Live + Mock adapters (Meta WABA, Razorpay, Turnstile, Sarvam 105B).
5. **Step 4 — Complete Backend API & Queue Workers (`apps/api`):** Implement `platform_config` Launch Gate middleware, Super-Admin modular APIs, Sarvam 105B hardened copy improver, Player/Privacy/Partner/Webhook routes, anti-cheat physics validator, atomic state guards, and transactional `wallet_ledger` + two-stage Campaign Queue.
6. **Step 5 — Customer Game PWA & `perfect-pour` (`apps/player`):** Implement Launch Gate Coming Soon state, slug hydration, discriminated-union flow controller, animated pre-game OTP + DPDP screen, lazy `GAME_REGISTRY` with conditional picker routing, public cafe directory home page (Section 8.5), procedural Canvas `perfect-pour` engine, offline retry, Canvas IG Story flex card, daily high-score pill, and Live Voucher screen with QR code and staff PIN. Assert $\le 150\text{ KB}$ gzipped.
7. **Step 6 — Partner Cafe Website/PWA & Super-Admin Panel (`apps/dashboard`):** Implement Launch Gate Coming Soon screen for Partner Portal, modular left-sidebar Super-Admin Panel (all 7 separate feature tabs), Partner Onboarding, dynamic multi-game configurator + live preview, Evergreen QR + Printable Poster Studio (`jsPDF`), Counter Redeem with QR scanner, Anonymized Analytics, Blind WhatsApp Blast Composer with Sarvam 105B Copy Improver, and Razorpay billing UI.
8. **Step 7 — Mandatory Audits & Iterative Loops (Max 4 Rounds, Score $\ge 9.0 / 10$):**
   * Run the **Mutually Exclusive State / Single-Source-of-Truth Audit** across backend and frontend.
   * Run **Anti-AI-Slop Scanner & Visual Silhouette Audit**.
   * Run **Iterative Adversarial Code & Security Review Loop** (Panel -> Fix -> Re-verify).
   * Run **Disposable Docker Headless Full-Stack QA & UI/UX Loop** (VP of Testing + Tester + UI/UX Product Designer -> Engineer Fix -> Fresh Docker Re-verify) until score $\ge 9.0 / 10$ with zero open bugs.
   * Log every lesson learned in `docs/LESSONS_LEARNED.md`.
9. **Step 8 — Final Delivery:** Confirm all Exit Gates are green and generate `README.md` + `.env.example` with one-command Docker local startup and headless full-stack test commands.