# apps/api

Unified API (`api.phirse.in`).

Cloudflare Workers with Hono, Drizzle ORM, Neon Postgres through Hyperdrive (`pg`, caching disabled), Durable Objects for rate limits, Cloudflare Queues.

So far: `/health`, `/v1/platform/status`, the Launch Gate, structured errors and the full database schema. Run `pnpm install`, then `pnpm typecheck`, `pnpm lint` and `pnpm test`. Database tests need Docker: `pnpm test:db`. Migrations: `pnpm db:generate` (after editing `src/db/schema.ts`), `pnpm db:migrate`, `pnpm db:seed`. Tasks: `API-*` in [docs/PROGRESS.md](../../docs/PROGRESS.md). Spec: sections 5, 8.1 and 9.
