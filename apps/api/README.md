# apps/api

Unified API (`api.phirse.in`).

Cloudflare Workers with Hono, Drizzle ORM, Neon Postgres through Hyperdrive (`pg`, caching disabled), Durable Objects for rate limits, Cloudflare Queues.

So far: `/health`, `/v1/platform/status`, the Launch Gate, structured errors and the full database schema. Run `pnpm install`, then `pnpm typecheck`, `pnpm lint` and `pnpm test`. Database tests need Docker: `pnpm test:db`. Migrations: `pnpm db:generate` (after editing `src/db/schema.ts`), `pnpm db:migrate`, `pnpm db:seed`. Tasks: `API-*` in [docs/PROGRESS.md](../../docs/PROGRESS.md). Spec: sections 5, 8.1 and 9.

## Run the API locally

Needs Docker and pnpm 12. Run every command below from `apps/api`.

1. Start the dev database. It is a `postgres:16-alpine` container on `127.0.0.1:54329` with its data in a named volume, so it survives restarts:

   ```sh
   pnpm dev:db:up
   ```

2. Apply the migrations and seed the bootstrap rows (the platform starts closed):

   ```sh
   DATABASE_URL=postgres://postgres:dev@127.0.0.1:54329/phirse pnpm db:migrate
   SUPPORT_EMAIL=dev@example.com DATABASE_URL=postgres://postgres:dev@127.0.0.1:54329/phirse pnpm db:seed
   ```

3. Create the local env file (gitignored) from the example:

   ```sh
   cp .dev.vars.example .dev.vars
   ```

4. Start the Worker: `pnpm dev`. It serves `http://localhost:8787` (Wrangler prints the port if it differs). `pnpm dev` reads the database through the `localConnectionString` on the `HYPERDRIVE` binding in `wrangler.jsonc`; its `id` is a placeholder until INF-1 creates the real Hyperdrive config.

To start over from an empty database, run `pnpm dev:db:reset`. It removes the volume, starts the database again, migrates and seeds it.

Stop the Worker with Ctrl-C. `pnpm dev:db:down` stops the database but keeps its data; `pnpm dev:db:reset` wipes it.
