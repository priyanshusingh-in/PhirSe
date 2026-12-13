# apps/api

Unified API (`api.phirse.in`).

Cloudflare Workers with Hono, Drizzle ORM, Neon Postgres through Hyperdrive (`pg`, caching disabled), Durable Objects for rate limits, Cloudflare Queues.

So far: `/health`, `/v1/platform/status`, the Launch Gate, structured errors and the full database schema. Run `pnpm install`, then `pnpm typecheck`, `pnpm lint` and `pnpm test`. Database tests need Docker: `pnpm test:db`. Migrations: `pnpm db:generate` (after editing `src/db/schema.ts`), `pnpm db:migrate`, `pnpm db:seed`. Tasks: `API-*` in [docs/PROGRESS.md](../../docs/PROGRESS.md). Spec: sections 5, 8.1 and 9.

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

A second run with the same email fails with a clear message and leaves no duplicate row. Sign-in itself (password plus authenticator-app code) arrives in the next task.
