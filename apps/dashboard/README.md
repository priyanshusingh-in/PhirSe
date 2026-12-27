# apps/dashboard

Partner cafe portal (`dashboard-phirse.bytefwd.tech`) and Super-Admin panel (`admin-phirse.bytefwd.tech`), one app with role-isolated routes. On a host starting `admin-` only Super-Admin is shown.

React, Vite, Tailwind CSS v4, React Router. Everything under `/admin` is the Super-Admin area; every other path is the partner area. The partner area asks `GET /v1/platform/status` and shows the launch-gate screens while the platform is closed. The admin area never calls the status endpoint and is always available.

Files under `src/partner/` must not import from `src/admin/`, and files under `src/admin/` must not import from `src/partner/`. `pnpm lint` enforces this. Both areas may use `src/shared/`.

Tailwind's default colour palette is switched off in `src/styles.css` (`--color-*: initial;`), so only the PhirSe tokens from [`DESIGN.md`](../../DESIGN.md) exist. Components use those token utilities only — no arbitrary values such as `bg-[#123456]`.

So far: the scaffold, the locked theme, the partner launch-gate screens, Super-Admin sign-in (email, password, authenticator code or recovery code, first-time authenticator setup with QR code and one-time recovery codes), the signed-in admin shell with a Sign out button, the **Launch gate** tab (platform status with a confirmation dialog, readiness checklist, Coming Soon and Grievance Officer text form, platform counts), the **Pricing** tab (current pricing, earlier versions, and a form that takes rupees, converts to paise with integer maths, and saves a new version after a confirmation dialog), the **AI and integrations** tab (encrypted third-party secrets with masked hints, Sarvam settings, and connection test buttons), the **Game catalog** tab (list games, edit name/description/config/on-off switch, versioning on config change, register new games), and the **Cities** tab (add, rename and turn off the cities cafes choose from). The partner portal has sign-up and sign-in, cafe settings with the directory listing and Local flavour, plan billing (the renew form shows only near the plan's end), game setup, voucher redeem by code or camera, and QR code and posters. Tasks: `DSH-*` and `ADM-*` in [docs/PROGRESS.md](../../docs/PROGRESS.md). Spec: sections 4, 6.2, 8.1 and 8.2.

## Run locally

Needs pnpm 12. Run every command from `apps/dashboard` except where shown.

1. Install the shared package first — the dashboard links to it:

   ```sh
   cd ../../packages/shared
   pnpm install
   cd ../../apps/dashboard
   pnpm install
   ```

2. Start the API on `http://localhost:8787` as described in [`apps/api/README.md`](../api/README.md) (dev database, migrations, seed, `pnpm dev`). The seed leaves the platform closed, so the partner area shows its Coming Soon screen.

3. Start the dashboard: `pnpm dev`. It serves `http://localhost:5174` (pinned in `vite.config.ts`) and proxies `/v1` to `http://localhost:8787`.

For the partner area on local ports, set `DASHBOARD_ORIGIN` in `apps/api/.dev.vars` to the address this server prints, so email links open here. The API's origin guard refuses every write from any other origin with 403, so `PLAYER_ORIGIN` and `DASHBOARD_ORIGIN` must be the exact origins the apps are served from (scheme, host and port). `VITE_PLAYER_ORIGIN` (default `http://localhost:5173`; the deploy sets it from `PLAYER_ORIGIN`) is the player address shown to owners and printed in the QR code and posters, so check it before anyone prints.

The API address can be overridden with `VITE_API_URL` (default empty, which means same origin). Fonts are loaded from `packages/shared/assets/fonts/`; do not copy them or use a CDN.

## Sign in locally

1. Create the Super-Admin account: `pnpm dev:db:admin` in `apps/api` (see its README), with the dev database up and `.dev.vars` copied from `.dev.vars.example`.
2. Start the API (`pnpm dev` in `apps/api`) and the dashboard (`pnpm dev` here).
3. Open `http://localhost:5174/admin`. With no session you are sent to `/admin/sign-in`.
4. Sign in with the admin email and password. The first time, the app shows the authenticator setup (QR code and setup key); type the 6-digit code, save the ten recovery codes, then continue. Later sign-ins ask for the code (or a recovery code) after the password.
5. After sign-in the **Launch gate** page is shown. "Go live" stays disabled until pricing exists. Open Pricing, save a first version, then use Go live on the Launch gate. Keys on the **AI and integrations** tab are saved write-only and cannot be shown again; the vendor test buttons make real calls (use fake keys when trying it locally). The **Game catalog** tab lists games (the seed has one, `perfect-pour`), lets you edit each game's name, description, configuration and on/off switch, and register new games (new games start off).

## Scripts

| Command | What it does |
| :-- | :-- |
| `pnpm dev` | Vite dev server with the `/v1` proxy |
| `pnpm build` | Production build into `dist/` |
| `pnpm preview` | Serve the production build |
| `pnpm typecheck` | `tsc --noEmit` |
| `pnpm lint` | ESLint, including the partner/admin isolation rule |
| `pnpm test` | Vitest with jsdom and Testing Library |

Before handing work over, run `pnpm typecheck && pnpm lint && pnpm test && pnpm build`.
