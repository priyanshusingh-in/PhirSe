# apps/api

Unified API (`api.phirse.in`).

Cloudflare Workers with Hono, Drizzle ORM, Neon Postgres through Hyperdrive (`pg`, caching disabled), Durable Objects for rate limits, Cloudflare Queues.

So far: `/health`, structured errors. Run `pnpm install`, then `pnpm dev`, `pnpm typecheck`, `pnpm lint` and `pnpm test`. Tasks: `API-*` in [docs/PROGRESS.md](../../docs/PROGRESS.md). Spec: sections 5, 8.1 and 9.
