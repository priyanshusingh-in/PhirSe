# apps/player

Customer game PWA (`play-phirse.bytefwd.tech/<cafe-slug>`) with a public cafe directory as its home page.

Vite, TypeScript, plain DOM. No React, no Tailwind, no UI framework and no router yet. Initial shell plus `perfect-pour` must stay at most 150 KB gzipped.

So far: the app shell, the Launch Gate check, and at `/<cafe-slug>` Continue with Google, consent, Perfect Pour and the voucher screen, with the cafe's Local flavour lines and a picker that shows when the day's win is used up or the rewards are gone. `/terms` has the player terms. `/` lists the cafes, with search, city filter and log out. `/privacy` has the notice, the stop link, and account deletion with its 30-day wait and restore. Tasks: `PLY-*` in [docs/PROGRESS.md](../../docs/PROGRESS.md). Spec: sections 4, 6, 8.4 and 8.5.

## Run it locally

You need pnpm 12, and the API dev server from [`apps/api/README.md`](../api/README.md). Run these commands from `apps/player` unless a step says otherwise.

1. Install dependencies. The player links to the shared package, so install that first, then the player:

   ```sh
   cd ../../packages/shared
   pnpm install
   cd ../../apps/player
   pnpm install
   ```

2. Start the API by following [`apps/api/README.md`](../api/README.md) (dev database, migrations, seed, `pnpm dev`). The platform is closed after seeding, so the player shows the Coming Soon screen.

3. Start the player:

   ```sh
   pnpm dev
   ```

   Vite serves `http://localhost:5173/` (it prints the address if the port is busy). Open it in a browser at 360 px wide or wider.

In development Vite proxies `/v1` to `http://localhost:8787`, so the page and the API share an origin and no CORS setup is needed. `VITE_API_URL` defaults to an empty string, which means "same origin". Set it (for example in `apps/player/.env.local`, which is gitignored) only if the API lives somewhere else; it is read when Vite starts or builds.

The voucher QR holds a dashboard address, `VITE_DASHBOARD_ORIGIN` (default `http://localhost:5174`). The dashboard's scanner accepts only its own origin, so set this to the dashboard you run before testing a scan.

To see the live screen, set `is_platform_live = true` in the database and reload; the API text is shown exactly as returned, as text, never as HTML.

## Scripts

Run from `apps/player`:

- `pnpm dev` — Vite dev server with the `/v1` proxy.
- `pnpm build` — production build into `dist/`.
- `pnpm preview` — serve the production build locally.
- `pnpm typecheck` — `tsc --noEmit`.
- `pnpm lint` — ESLint with type-aware rules.
- `pnpm test` — Vitest with jsdom.
- `pnpm check:budget` — after `pnpm build`, gzip every `.js` and `.css` file in `dist/`, add the size of the Plus Jakarta Sans latin font file (from `packages/shared/assets/fonts/`, counted raw because it is already compressed), print a table and fail if the total is over 153600 bytes (150 KB).

The fonts are loaded from `packages/shared/assets/fonts/` with relative `@font-face` URLs; no font files are copied into this app and no CDN is used.
