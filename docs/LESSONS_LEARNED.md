# Lessons Learned

Read this before writing or changing code. Add a row for every bug, state overlap, security flaw or UX defect found.

## Backend & Database (API, Queues, Ledger, State Transitions)

| Bug ID | Scope | Symptom | Root Cause | Fix Applied | Permanent Prevention Rule |
| :--- | :--- | :--- | :--- | :--- | :--- |
| BE-001 | Repo, `packages/shared` | A new or rewritten file in shared does not appear in an app: stale types, no error | pnpm copies a `file:` directory dependency; in the test only in-place edits showed up | Apps use `link:../../packages/shared` (spec 4) | Never use `file:` for `packages/shared`. After adding a dependency line, check `node_modules/@phirse/shared` is a symlink |
| BE-002 | Repo, all apps | `pnpm install` fails with `ERR_PNPM_IGNORED_BUILDS` for `esbuild` and `workerd` | pnpm 12 does not run dependency install scripts until approved | `pnpm approve-builds esbuild workerd` writes `allowBuilds` to the app's `pnpm-workspace.yaml` | Approve builds by name, one package at a time; never `--all` |
| BE-003 | Repo, tooling | `code-review-graph install` replaced `.claude/settings.json`, dropping the anti-slop hook | The installer writes its own hooks instead of merging | Merged both hook sets by hand | After any tool edits `.claude/settings.json`, diff it and confirm the anti-slop hook is still there |
| BE-004 | `apps/api` | `new URL(import.meta.url)` fails typecheck once `node` types are loaded next to `@cloudflare/workers-types` | The two packages declare different global `URL` types | Node-only files use `import.meta.dirname` and `node:path` | Keep URL-based path code out of Node-only files; keep Node-only files (migrations, test helpers, seeds) out of the Worker import graph |
| BE-005 | `apps/api`, `wrangler.jsonc` | `wrangler deploy --dry-run` rejects a Hyperdrive binding with `"hyperdrive[0]" bindings must have a "id" field` | Wrangler requires an `id` on every Hyperdrive binding, even when `localConnectionString` supplies the local database | Added a clearly fake `phirse-dev-placeholder` id with `TODO(INF-1): replace with the real Hyperdrive id`, plus `localConnectionString` for `pnpm dev` | Keep the placeholder and TODO until INF-1; never commit a real-looking id or a secret in Wrangler config |
| BE-006 | `apps/api` scripts, README | `pnpm dev:db:reset` fails on Windows with `'DATABASE_URL' is not recognized` | pnpm runs scripts with `cmd.exe` on Windows, which does not understand `VAR=value command` | Moved the dev database steps into `tests/fullstack/dev-db.mjs`, a Node script that sets the environment itself | Never put `VAR=value command` or bash-only syntax in a package script or a README command meant for all machines; use a Node script |
| BE-007 | `apps/player`, `pnpm install` | An install created `apps/player/pnpm-workspace.yaml` holding `minimumReleaseAgeExclude` for `eslint@10.17.0` and `eslint-scope@9.1.3`, bypassing pnpm's supply-chain delay, and looking like a workspace file | pnpm 12 refuses packages published within its minimum release age; the install recorded an exclusion instead of using the older versions the repo already pins | Set `eslint` 10.16.0 and `typescript-eslint` 8.74.0 (same as `apps/api` and `packages/shared`), deleted `pnpm-workspace.yaml`, rebuilt the lockfile with `pnpm clean --lockfile`, then `pnpm install` finished with no exclusion | Never add `minimumReleaseAgeExclude`; pin an older accepted version instead. In a non-workspace package, commit any `pnpm-workspace.yaml` pnpm creates, but never add `packages:` to it |

## Frontend, PWA & Canvas (Player Client, Dashboard, UI/UX, State Machines)

| Bug ID | Scope | Symptom | Root Cause | Fix Applied | Permanent Prevention Rule |
| :--- | :--- | :--- | :--- | :--- | :--- |
| FE-001 | `apps/player`, `scripts/check-budget.mjs` | `pnpm check:budget` crashed with `ENOENT ... apps/packages/shared/assets/fonts/...` after a correct build | A `new URL()` relative to a script in `scripts/` needs one more `../` to reach the repo root than a file in `src/` does | Changed the font URL to `../../../packages/shared/...` | When resolving a repo path from a file under `scripts/`, count the directory depth from that file, not from `package.json` |
| FE-002 | Player headless QA (this machine) | `document.fonts.check('16px "Plus Jakarta Sans"')` stayed `false` and both `@font-face` entries reported `status: "error"`, although the `woff2` request returned 200 and `new FontFace(...).load()` worked | The worker machine has no system fontconfig (`/etc/fonts` is missing), so Chrome cannot initialise its font backend; this is a machine defect, not an app defect | Extracted `fontconfig-config` and `fonts-dejavu-core` from Debian packages into `/tmp` and pointed `FONTCONFIG_FILE`/`FONTCONFIG_PATH` at them; the real font then loaded | When a headless browser reports every font as failed, check the machine's font setup (`fc-list`, `/etc/fonts`) before changing app CSS; run Chrome with a known fontconfig |
| FE-003 | `apps/dashboard`, theme-lock test | Calling Tailwind v4 `compile()` on CSS with `@import "tailwindcss"` failed with `No loadStylesheet function provided to compile` | The compile API needs the test to resolve imported stylesheets, and Vite's jsdom transform does not provide a normal file `import.meta.url` for deriving the repo path | The test supplies Tailwind's `loadStylesheet` callback and derives the app root from Vitest's working directory | When testing Tailwind's compile API, provide a stylesheet loader for imports and use a test-runner-stable filesystem root rather than assuming `import.meta.url` is a `file:` URL |

## Design Craft & Anti-AI-Slop

| Bug ID | Scope | Symptom | Root Cause | Fix Applied | Permanent Prevention Rule |
| :--- | :--- | :--- | :--- | :--- | :--- |

## Security, Privacy & AI Security

| Bug ID | Scope | Symptom | Root Cause | Fix Applied | Permanent Prevention Rule |
| :--- | :--- | :--- | :--- | :--- | :--- |

## Docker Headless QA & Testing Harness

| Bug ID | Scope | Symptom | Root Cause | Fix Applied | Permanent Prevention Rule |
| :--- | :--- | :--- | :--- | :--- | :--- |
| QA-001 | Local dev machine (Linux) | `docker` commands fail with `permission denied while trying to connect to the Docker API at unix:///var/run/docker.sock`, although the user is listed in the `docker` group | The `docker` group was added after the login session started, so the current process lacks that supplementary group | Ran the commands through `sg docker -c '...'`, which needs no root because the membership already exists | After adding a user to `docker`, start a fresh login shell (or use `sg docker`) before running Docker; do not reach for `sudo` |
| QA-002 | `apps/api`, `pnpm dev` | Stopping `pnpm dev` left `wrangler dev` and `workerd` running; killing a `workerd` child made a new one appear | `wrangler dev` detaches from the pnpm process, and the wrangler Node process owns and respawns its `workerd` children | Killed the top `wrangler.js dev` Node process (then any remaining `workerd`), not the pnpm wrapper | To stop a dev server, find the `wrangler.js dev` process with `ps` and stop that first; confirm port 8787 is closed before reporting |
| QA-003 | Worker shell cleanup | A cleanup command killed its own shell (`Exit code 143`) before stopping the remaining processes | `pgrep -f 'wrangler.js dev'` also matches the invoking shell, whose command line contains that same literal string | Re-ran with `pgrep -f 'wrangler[.]js dev'`, whose own command line does not match the pattern | Always bracket one character (`[.]`) in `pgrep -f` patterns used from a command line, or match on a process name instead |
