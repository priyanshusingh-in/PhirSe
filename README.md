# PhirSe

*"Once More / Again": play again, visit again.*

A cafe loyalty game platform. Customers scan a QR code, play a short game and win a voucher. Cafes manage rewards and WhatsApp offers without ever seeing customer phone numbers.

Status: **planning**. No application code yet. See [docs/PROGRESS.md](docs/PROGRESS.md).

## Layout

One GitHub repository, independently buildable apps.

| Folder | What it is | Domain |
| :--- | :--- | :--- |
| [apps/player](apps/player/) | Customer game PWA | `play.phirse.in` |
| [apps/dashboard](apps/dashboard/) | Partner cafe PWA and Super-Admin panel | `app.phirse.in`, `admin.phirse.in` |
| [apps/api](apps/api/) | Unified API | `api.phirse.in` |
| [packages/shared](packages/shared/) | Types, Zod schemas, state machines | |
| [tests/fullstack](tests/fullstack/) | Disposable Docker full-stack test harness | |
| [docs](docs/) | Progress tracker and lessons learned | |

### Independence rules

- Each app and package has its own `package.json`, lockfile and CI job.
- No root workspace and no Turborepo.
- Apps never import from each other.
- Shared code is consumed only through `packages/shared`, as `"file:../../packages/shared"`. If an app moves to its own repository, only that one dependency line has to change.

## Environments

| Branch | Environment | Database |
| :--- | :--- | :--- |
| `release/dev` (default) | dev | own Neon project |
| `release/qa` | QA | own Neon project |
| `release/production` | production | own Neon project |

Changes are promoted `release/dev` to `release/qa` to `release/production`.

Hosting is Cloudflare (static assets for the frontends, Workers for the API) with Neon Postgres, on free tiers. Limits that affect the design are listed in [docs/PROGRESS.md](docs/PROGRESS.md#free-tier-limits-to-design-around).

## Specification

[phirse_claude_code_implementation_plan.md](docs/phirse_claude_code_implementation_plan.md)
