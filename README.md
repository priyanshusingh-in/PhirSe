# PhirSe

**More repeat customers for cafes and other local businesses.** *"PhirSe" means "once again": come back again.*

![PhirSe: scan, pour, win, return](docs/pitch/phirse-infographic.png)

![Features for customers and cafes; how email addresses and payments are handled; what PhirSe is built with](docs/pitch/phirse-inside.png)

## Your data and payments

- Customer email addresses are stored with AES-256 encryption. Cafes send offers through PhirSe and never see them.
- Offer boxes start unticked, and every offer email has a stop link.
- Passwords and staff PINs are kept only in a scrambled form.
- A customer can ask to delete their account; it is erased after 30 days.
- Cafes pay through Razorpay. PhirSe does not see or keep card or UPI details, checks payment signatures, and charges nothing automatically.

Policies: [privacy for customers](https://play-phirse.bytefwd.tech/privacy) · [privacy for cafes](https://dashboard-phirse.bytefwd.tech/privacy) · [terms](https://dashboard-phirse.bytefwd.tech/terms) · [refunds](https://dashboard-phirse.bytefwd.tech/refunds)

## Tech stack

| Part | Built with |
| :--- | :--- |
| Customer app | TypeScript, Vite, HTML canvas game, installable web app |
| Cafe dashboard | React, TypeScript, Tailwind CSS, Vite |
| Back end | Cloudflare Workers, Hono, Drizzle ORM, Zod |
| Data | Neon Postgres, Cloudflare R2, Durable Objects, Queues |
| Services | Razorpay, Google sign-in, Resend, Sarvam 105B, Sarvam Mayura |

## The problem

A first visit is easy to get; the second is what keeps a small business going. Stamp cards get lost and loyalty apps ask for a download. PhirSe is meant to raise repeat visits: a reason to come back today, a way to invite the customer again later, and numbers that show what happened. We have not yet measured how much it raises them.

## How it works

1. A customer scans the cafe's QR code and signs in with Google.
2. They play **Perfect Pour**: hold to pour the chai, let go just before the line, three cups. The server recomputes every score from how long they held.
3. A winning average gets a voucher, which staff redeem by scanning its QR code or with the staff PIN. A losing player can try again for free.
4. The cafe sets the reward, how many are given in a day and how often one person can win.

The game's look and rules: [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md).

## Indian languages

Buttons, rewards and dates are in English. Each cafe picks a **Local flavour** for the short lines at the emotional moments: Hindi, Tamil, Telugu, Kannada, Malayalam, Marathi, Bengali, Gujarati, Punjabi, or English only. They are written in Latin letters, as people type them, in [packages/shared/src/flavour.ts](packages/shared/src/flavour.ts). Native speakers have not checked them yet. The consent screen and privacy notice are also offered in Hindi.

## What is next

This is the first version and it is still being built. Today two Sarvam models are in use (below). Planned, **not built yet**, all aimed at bringing customers back and helping the business tell them why:

| Planned | Sarvam product | What it would do |
| :--- | :--- | :--- |
| Speak your offer | Saaras (speech to text) | The owner says the offer aloud instead of typing it |
| A voice for the game | Bulbul (text to speech) | The local lines are spoken, not only shown |
| Quick set-up | Document AI | Rewards suggested from a photo of the menu |
| Adverts for partners | Sarvam 105B and others | Posters and social captions from one offer |

Offers keep going only to customers who agreed to receive them.

## Sarvam AI

A cafe owner types one rough line and **Sarvam 105B** returns three email offer drafts (Warm Local, Direct Offer, Hinglish Friendly) in English, Hindi or Hinglish. It is behind the "Improve copy" button on the offers screen. Code: [apps/api/src/providers/sarvam.ts](apps/api/src/providers/sarvam.ts).

On the same screen, **Mayura** translates the offer into Hindi, Tamil, Telugu, Kannada, Malayalam, Marathi, Bengali, Gujarati or Punjabi. The owner reads it before using it. For languages other than Hindi, the email's subject and stop line stay in English.

PhirSe gives a customer a reason to come back. They scan a QR code, play a game that takes under a minute and win a reward to redeem at the counter. No app to download and no stamp card to lose. The business can then invite them back with email offers, without ever seeing their email addresses, and sees how many played, won and redeemed. Cafes come first.

Status: **work in progress.** Production was first deployed on 2026-12-26. Locally, everything runs with mock email, sign-in and payment services. See [docs/PROGRESS.md](docs/PROGRESS.md).

## Layout

One GitHub repository, independently buildable apps.

| Folder | What it is | Domain |
| :--- | :--- | :--- |
| [apps/player](apps/player/) | Customer game PWA | `play-phirse.bytefwd.tech` |
| [apps/dashboard](apps/dashboard/) | Partner cafe PWA and Super-Admin panel | `dashboard-phirse.bytefwd.tech`, `admin-phirse.bytefwd.tech` |
| [apps/api](apps/api/) | Unified API | served at `/v1` on each app host |
| [packages/shared](packages/shared/) | Types, Zod schemas, state machines | |
| [tests/fullstack](tests/fullstack/) | Disposable Docker full-stack test harness | |
| [docs](docs/) | Spec, progress tracker, lessons learned, styleguide, [task briefs](docs/TASKS.md) | |
| [tooling/anti-slop](tooling/anti-slop/) | Design anti-pattern scanner | |

### Independence rules

- Each app and package has its own `package.json`, lockfile.
- No root workspace and no Turborepo.
- Apps never import from each other.
- Shared code is consumed only through `packages/shared`, as `"link:../../packages/shared"` (a symlink, so edits show up at once). If an app moves to its own repository, only that one dependency line has to change.

## Run it locally

You need Node 24, pnpm 12 and Docker.

1. `cd packages/shared && pnpm install`
2. API, with its database and seed data: [apps/api/README.md](apps/api/README.md)
3. Player: [apps/player/README.md](apps/player/README.md)
4. Cafe dashboard and Super-Admin: [apps/dashboard/README.md](apps/dashboard/README.md)

Accounts, keys and deployment: [docs/SETUP.md](docs/SETUP.md).

## Environments

| Branch | Environment | Database |
| :--- | :--- | :--- |
| `release/dev` (default) | not deployed | throwaway Postgres in Docker |
| `release/production` | production, the only deployed one | Neon project `phirse` |

Changes are promoted `release/dev` to `release/production` by pull request, merged by the owner. Branch protection is not enabled.

Hosting is Cloudflare (static assets for the frontends, Workers for the API) with Neon Postgres, on free tiers. Limits that affect the design are listed in [docs/PROGRESS.md](docs/PROGRESS.md#free-tier-limits-to-design-around).

## Design

[DESIGN.md](DESIGN.md) and the [styleguide](docs/styleguide.html) (open it in a browser from a clone).

## Specification

[phirse_claude_code_implementation_plan.md](docs/phirse_claude_code_implementation_plan.md)

## License

No license is granted: all rights reserved. Third-party parts (fonts in `packages/shared/assets/fonts`, `tooling/anti-slop`) keep their own licenses.
