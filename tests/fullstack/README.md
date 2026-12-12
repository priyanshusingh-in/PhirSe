# tests/fullstack

Disposable full-stack test harness: throwaway Docker Postgres, local API and frontends, Playwright headless Chrome.

So far: `docker-compose.test.yml` and `with-db.mjs` (throwaway Postgres for database tests; see `pnpm test:db` in `apps/api`). The API, frontend and Playwright steps are not built yet. Tasks: `QA-*` in [docs/PROGRESS.md](../../docs/PROGRESS.md). Spec: section 10.
