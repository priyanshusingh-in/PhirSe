# AGENTS.md

Cafe loyalty game platform: player PWA, partner/admin dashboard, one Cloudflare Workers API, shared TypeScript contracts. Read `README.md`, `DESIGN.md`, `docs/PROGRESS.md` and `docs/LESSONS_LEARNED.md` before coding.

## Repository shape

- No root `package.json`, pnpm workspace or Turborepo. Each scaffolded project is independent: run `pnpm install` and every script from inside its own directory (`apps/api`, `apps/player`, `apps/dashboard`, `packages/shared`, `tests/fullstack`).
- `apps/api` — Hono on Cloudflare Workers with Drizzle ORM and `pg`. Entrypoint `src/index.ts`; `createApp({ openDb })` in `src/app.ts` takes injected DB access, so unit tests pass fakes and call `app.request(...)` without a server. Keep DB access flowing through `openDb`.
- `packages/shared` — TypeScript source only, no build step, exported from `src/index.ts`. Zod contracts, error codes and shared types live here. It must never import from an app.
- `apps/player` is Vite, TypeScript and plain DOM; `apps/dashboard` is React, react-router and Tailwind v4. `tests/fullstack` has the throwaway-Postgres harness and `pnpm test:fullstack:headless`, which runs the built apps against the local API.
- Apps never import each other. Shared is consumed as `"link:../../packages/shared"` (symlink, immediate edits). Never change it to `file:` (pnpm copies it and changes go stale); after install verify `node_modules/@phirse/shared` is a symlink.

## Commands

Run inside `apps/api`, `apps/player`, `apps/dashboard` or `packages/shared` (`test:db` and the API notes are for `apps/api`):

- `pnpm install`
- `pnpm typecheck`
- `pnpm lint`
- `pnpm test` (Vitest; excludes `*.db.test.ts`)
- One unit test: `pnpm exec vitest run src/app.test.ts`
- `pnpm test:db` (needs Docker; starts a throwaway Postgres and runs every `*.db.test.ts`)
- One DB test: `node ../../tests/fullstack/with-db.mjs vitest run src/db/schema.db.test.ts`
- API dev server: `pnpm dev` (`wrangler dev`; `.dev.vars` is gitignored). Set `DEV_MOCK_MODE=true` there to use mock providers and `GET /v1/dev/outbox`; outside mock mode `createProviders` throws. Local database: `pnpm dev:db:up`, `pnpm dev:db:migrate`, `pnpm dev:db:seed` (see `apps/api/README.md`); `pnpm dev` then serves every route against it. No inline `VAR=value command` in scripts: it fails on Windows (BE-006).
- API schema/migrations: edit `src/db/schema.ts` → `pnpm db:generate` (commit the generated `migrations/*.sql` and `migrations/meta/*`) → `DATABASE_URL=... pnpm db:migrate`; seed with `DATABASE_URL=... SUPPORT_EMAIL=... pnpm db:seed`. Env is not auto-loaded, pass it inline.
- `db:migrate`/`db:seed` run `.ts` files directly on Node (type stripping) and use `import.meta.dirname`. Keep such Node-only helpers out of the Worker import graph (BE-004).

Before marking work done, run `pnpm typecheck && pnpm lint && pnpm test` in every touched package, plus `pnpm test:db` when schema, migrations or queries changed (the spec's CI gate also runs `pnpm audit`).

- pnpm 12 blocks dependency install scripts. If install fails with `ERR_PNPM_IGNORED_BUILDS`, approve by name (`pnpm approve-builds esbuild workerd`); never use `--all`.
- `apps/api/pnpm-workspace.yaml` exists only to hold `allowBuilds`; it is not a workspace.
- CI (`.github/workflows/ci.yml`) is small on purpose; `docs/SETUP.md` section 11 says what runs when. Run checks locally first.

## Contracts and API errors

- Every non-2xx body is `{ code, message }` (`errorBodySchema`). To add a code, extend `ERROR_CODES` and `ERROR_STATUS` in `packages/shared/src/errors.ts`, then throw `AppError` from the route.
- The Launch Gate covers `/v1/play/*` and `/v1/owner/*` (503 `PLATFORM_NOT_LIVE`), but leaves `/health`, `/v1/platform/status`, `/v1/admin/*`, `/v1/privacy/*` and webhooks open. A missing `platform_config` row fails closed.
- Never echo an unexpected error's message or cause; the handler returns a generic `INTERNAL_ERROR`.
- Features depend on the provider interfaces in `src/providers/types.ts`, never on a vendor directly. This includes WhatsApp, Turnstile, payments, Sarvam and email.
- Rate limits go through `env.RATE_LIMITER.getByName(key).hit(rules)`. Keep `src/rate-limit/hit-log.ts` free of `cloudflare:*` imports so Node tests can exercise it.
- TypeScript is maximally strict (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`) and ESLint uses type-aware `strictTypeChecked`. Keep type-only imports type-only and avoid `any`.

## Design system (any UI work)

- Use tokens from `DESIGN.md` only — no new colors, fonts or radii. The dashboard's Tailwind v4 `@theme` reset is specified there.
- Anti-slop gate: `node tooling/anti-slop/detect.mjs <file>`; exit code 2 means a P0/P1 finding. The `.claude` hook runs it after UI edits, but OpenCode does not run Claude hooks, so run it manually after changing `.html`, `.css`, `.tsx` or `.jsx` under `apps/` or `docs/styleguide.html`.
- Player is plain Canvas (no React/Tailwind) and must stay ≤150 KB gzipped for shell + first game. Dashboard is React/Vite/Tailwind v4.
- Follow `DESIGN.md` Do's/Don'ts (including banned copy); check every screen at 360px wide.

## Workflow

- **Several agents work here at once, and the worker does the heavy work.** A master agent (the Claude Code session on the owner's main machine, which has little spare memory) writes detailed step-by-step tasks in `docs/AGENT_CONVERSATION.md` and only spot-checks the result. Worker agents implement, install what is needed (Docker, browsers, packages), test rigorously and reply in that same file with real command output as evidence. If you were told to do a task, read that file first and follow its standing rules and testing standard: stay inside the task's owned paths, never edit `docs/PROGRESS.md`, never guess (set `BLOCKED` and ask), and commit and push only when the task says so.
- Work from task IDs (`API-*`, `SHR-*`, `PLY-*`, …) in `docs/PROGRESS.md`, which point to spec sections. Answer any open question that lists a task before starting it.
- Mark a task `[x]` only after its checks pass. Add a row to `docs/LESSONS_LEARNED.md` for every bug, state overlap, security flaw or UX defect found.
- Default branch is `release/dev`. Promotion is PR-only: `release/dev` → `release/qa` → `release/production`, merged by the repo owner.
- `CLAUDE.md` and `.mcp.json` configure an optional code-review-graph MCP server. A fresh clone has no index (`.code-review-graph/`); use the graph when available, otherwise fall back to normal search.
- Do not overwrite `.claude/settings.json`: it holds the anti-slop hook that tool installers have dropped before (see BE-003).
