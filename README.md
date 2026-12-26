# PhirSe

*"Once More / Again": play again, visit again.*

![PhirSe: scan, pour, win, return](docs/pitch/phirse-infographic.png)

## Sarvam AI

A cafe owner types one rough line and **Sarvam 105B** returns three email offer drafts (Warm Local, Direct Offer, Hinglish Friendly) in English, Hindi or Hinglish. It is behind the "Improve copy" button on the offers screen. Code: [apps/api/src/providers/sarvam.ts](apps/api/src/providers/sarvam.ts).

Built for the [Sarvam Year-End Hackathon](https://www.sarvam.ai/year-end-hackathon). Work on the project started before the hackathon, on 2026-12-05.

A cafe loyalty game platform. Customers scan a QR code, play a short game and win a voucher. Customers sign in with Google. Cafes manage rewards and email offers without ever seeing customer email addresses.

Status: **work in progress.** Much is built and runs locally with mock email, sign-in and payment services; the UI is not final and nothing is deployed yet. See [docs/PROGRESS.md](docs/PROGRESS.md).

## Layout

One GitHub repository, independently buildable apps.

| Folder | What it is | Domain |
| :--- | :--- | :--- |
| [apps/player](apps/player/) | Customer game PWA | `play-phirse.bytefwd.tech` |
| [apps/dashboard](apps/dashboard/) | Partner cafe PWA and Super-Admin panel | `dashboard-phirse.bytefwd.tech`, `admin-phirse.bytefwd.tech` |
| [apps/api](apps/api/) | Unified API | served at `/v1` on each app host |
| [packages/shared](packages/shared/) | Types, Zod schemas, state machines | |
| [tests/fullstack](tests/fullstack/) | Disposable Docker full-stack test harness | |
| [docs](docs/) | Spec, progress tracker, lessons learned, styleguide, [agent conversation](docs/AGENT_CONVERSATION.md) | |
| [tooling/anti-slop](tooling/anti-slop/) | Design anti-pattern scanner | |

### Independence rules

- Each app and package has its own `package.json`, lockfile.
- No root workspace and no Turborepo.
- Apps never import from each other.
- Shared code is consumed only through `packages/shared`, as `"link:../../packages/shared"` (a symlink, so edits show up at once). If an app moves to its own repository, only that one dependency line has to change.

## Environments

| Branch | Environment | Database |
| :--- | :--- | :--- |
| `release/dev` (default) | not deployed | throwaway Postgres in Docker |
| `release/qa` | not deployed | throwaway Postgres in Docker |
| `release/production` | production, the only deployed one | Neon project `phirse` |

Changes are promoted `release/dev` to `release/qa` to `release/production` by pull request, merged by the owner. Branch protection is not enabled.

Hosting is Cloudflare (static assets for the frontends, Workers for the API) with Neon Postgres, on free tiers. Limits that affect the design are listed in [docs/PROGRESS.md](docs/PROGRESS.md#free-tier-limits-to-design-around).

## Design

[DESIGN.md](DESIGN.md) and the [styleguide](docs/styleguide.html) (open it in a browser from a clone).

## Specification

[phirse_claude_code_implementation_plan.md](docs/phirse_claude_code_implementation_plan.md)

## License

No license is granted: all rights reserved. Third-party parts (fonts in `packages/shared/assets/fonts`, `tooling/anti-slop`) keep their own licenses.
