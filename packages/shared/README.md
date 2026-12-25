# packages/shared

Shared TypeScript types, Zod schemas, state machine unions, `GameModule` interface, DPDP consent texts and error codes.

Apps consume it as `"link:../../packages/shared"` (a symlink, so edits show up at once). It must not import from any app.

Holds error codes, state unions, request and response schemas, the Perfect Pour rules, consent and privacy texts and campaign templates. Several schemas describe routes that are not built yet. Run `pnpm install`, then `pnpm typecheck`, `pnpm lint` and `pnpm test`. Tasks: `SHR-*` in [docs/PROGRESS.md](../../docs/PROGRESS.md).
