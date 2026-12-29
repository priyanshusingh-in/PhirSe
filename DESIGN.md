---
version: alpha
name: PhirSe
description: One token set for a cafe-counter player app and a ledger-style partner and admin dashboard.
colors:
  primary: "#155E4B"
  canvas: "#F4EEE2"
  surface: "#FFFFFF"
  ink: "#18181B"
  ink-muted: "#5B5A55"
  border: "#E3D9C6"
  control: "#8A877E"
  brand: "#155E4B"
  brand-hover: "#0F4A3B"
  leaf: "#E7F0EC"
  marigold: "#C86D1F"
  marigold-ink: "#8F4A0E"
  danger: "#B3261E"
  warning: "#8A5A00"
  black: "#000000"
typography:
  display:
    fontFamily: Plus Jakarta Sans
    fontSize: 32px
    fontWeight: 750
    lineHeight: 1.15
    letterSpacing: -0.02em
  title:
    fontFamily: Plus Jakarta Sans
    fontSize: 22px
    fontWeight: 700
    lineHeight: 1.25
    letterSpacing: -0.01em
  heading:
    fontFamily: Plus Jakarta Sans
    fontSize: 17px
    fontWeight: 650
    lineHeight: 1.35
  body:
    fontFamily: Plus Jakarta Sans
    fontSize: 15px
    fontWeight: 400
    lineHeight: 1.5
  body-player:
    fontFamily: Plus Jakarta Sans
    fontSize: 16px
    fontWeight: 450
    lineHeight: 1.5
  label:
    fontFamily: Plus Jakarta Sans
    fontSize: 13px
    fontWeight: 650
    lineHeight: 1.35
  small:
    fontFamily: Plus Jakarta Sans
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.45
  figure:
    fontFamily: IBM Plex Mono
    fontSize: 15px
    fontWeight: 500
    lineHeight: 1.4
    fontFeature: '"tnum"'
  code:
    fontFamily: IBM Plex Mono
    fontSize: 32px
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: 0.12em
rounded:
  sm: 10px
  md: 16px
spacing:
  xs: 4px
  sm: 8px
  md: 12px
  lg: 16px
  xl: 24px
  2xl: 32px
  3xl: 48px
motion:
  press:
    duration: 120ms
    timingFunction: ease-out
  sheet:
    duration: 220ms
    timingFunction: cubic-bezier(0.2, 0.8, 0.2, 1)
components:
  page:
    backgroundColor: "{colors.canvas}"
    textColor: "{colors.ink}"
    typography: "{typography.body}"
  panel:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.md}"
    padding: 16px
  panel-note:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink-muted}"
  button-primary:
    backgroundColor: "{colors.marigold}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    height: 48px
  button-primary-hover:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.canvas}"
  button-secondary:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
    height: 48px
  button-danger:
    backgroundColor: "{colors.danger}"
    textColor: "{colors.surface}"
    rounded: "{rounded.sm}"
    height: 48px
  status-live:
    backgroundColor: "{colors.leaf}"
    textColor: "{colors.brand}"
    rounded: "{rounded.sm}"
  status-warning:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.warning}"
  reward:
    backgroundColor: "{colors.marigold}"
    textColor: "{colors.ink}"
    rounded: "{rounded.sm}"
  reward-text:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.marigold-ink}"
---

# PhirSe design system

Preview: [docs/styleguide.html](docs/styleguide.html). Status: **approved by the product owner (DES-4), 2026-12-06**.

## Overview

PhirSe ("once more") has two surfaces that share one set of tokens.

- **Player app: counter craft.** Used on a phone, often outdoors in bright sun, with one thumb. Large type, solid fills, ink edges. The one memorable object is the **voucher**: a counter token with a perforated stub that the customer shows to staff.
- **Partner and Super-Admin dashboard: ledger.** Used to check money, caps and settings. White panels, 1px hairlines, tabular figures, no decoration.

Boldness is spent on the voucher and the game. Everything else stays quiet.

## Colors

| Token | Value | Use |
| :--- | :--- | :--- |
| `canvas` | #F4EEE2 | Page ground |
| `surface` | #FFFFFF | Panels, inputs, sheets |
| `ink` | #18181B | Text |
| `ink-muted` | #5B5A55 | Secondary text (6.45:1 on canvas) |
| `border` | #E3D9C6 | Decorative hairlines only |
| `control` | #8A877E | Boundary of inputs and secondary buttons (at least 3:1) |
| `brand` / `primary` | #155E4B | Primary action, live status, links |
| `brand-hover` | #0F4A3B | Hover and pressed |
| `leaf` | #E7F0EC | Pale ground for live and success states |
| `marigold` | #C86D1F | Reward fills with ink text; never body text |
| `marigold-ink` | #8F4A0E | Reward text on white |
| `danger` | #B3261E | Errors and destructive actions |
| `warning` | #8A5A00 | Warnings |
| `black` | #000000 | Text on a cafe's own colour, and QR codes |

Rules:

- `border` is 1.3:1. It must never be the only thing showing where an input is. Use `control`.
- `marigold` is 3.71:1 on white. Text on a marigold fill is `ink` (4.78:1).
- State is never colour alone: always pair it with a word.
- **Cafe accent.** A cafe's brand colour is a fill only, never a text colour. Text on it is `#FFFFFF` or `#000000`, whichever has the higher contrast. This is at least 4.58:1 for every colour.

### Tailwind v4 lock (`apps/dashboard`)

```css
@theme {
  --color-*: initial;
  --color-canvas: #F4EEE2;
  --color-surface: #FFFFFF;
  --color-ink: #18181B;
  --color-ink-muted: #5B5A55;
  --color-border: #E3D9C6;
  --color-control: #8A877E;
  --color-brand: #155E4B;
  --color-brand-hover: #0F4A3B;
  --color-leaf: #E7F0EC;
  --color-marigold: #C86D1F;
  --color-marigold-ink: #8F4A0E;
  --color-danger: #B3261E;
  --color-warning: #8A5A00;
  --color-black: #000000;
  --radius-*: initial;
  --radius-sm: 10px;
  --radius-md: 16px;
  --font-sans: "Plus Jakarta Sans", "Noto Sans Devanagari", sans-serif;
  --font-mono: "IBM Plex Mono", monospace;
}
```

## Typography

- **Plus Jakarta Sans** for all interface text.
- **Noto Sans Devanagari** for Hindi.
- **IBM Plex Mono** only for money in paise tables and voucher codes, with tabular figures.
- **Baloo 2** (800, Latin) for headings, keys and the game on a cafe's player screens only. Those screens also use hard ink shadows, an awning and warm paper; see [docs/GAME_DESIGN.md](docs/GAME_DESIGN.md).

Font files live in `packages/shared/assets/fonts/` with their OFL licences. No font CDN.

- Every `@font-face` declares a `unicode-range`, so a file downloads only when its characters appear. `₹` is in the `latin-ext` files.
- Hindi text uses `lang="hi"` and a line height of 1.7.
- **Player budget:** font files count toward the 150 KB limit. The player ships Jakarta Latin (27 KB) and Baloo 2 Latin (20 KB), plus `latin-ext` (21 KB) and one Devanagari weight (50 KB) only when used. Hindi headings use size, not weight.
- Body text is 15px on the dashboard and 16px on the player. Inputs are at least 16px so phones do not zoom.

## Layout

- Spacing steps: 4, 8, 12, 16, 24, 32, 48.
- Player: one column, `max-width: 430px`, `100dvh`, primary action in the bottom third. From 900px wide, cafe screens put Chotu beside the text and the cafe list becomes a card grid.
- Dashboard: partner sidebar from 1024px wide, one scrolling row below that; Super-Admin sidebar from 900px. Content is left aligned.
- Tables scroll inside their own box; the page never scrolls sideways.
- Tap targets: at least 48px on the player, 44px on the dashboard.

## Elevation & Depth

Flat. Panels are separated by hairlines and ground colour. No card shadows, gradients or blur. Dialogs and the bottom sheet use a solid scrim.

## Shapes

- 10px: buttons, inputs, tags. 16px: panels and sheets. The buttons and colours match the landing page.
- Player primary buttons have a 3px solid `ink` bottom edge, like a counter key, that compresses on press.
- The voucher has a dashed tear line with a notch at each end. Nothing else uses it.

## Motion & Micro-interaction

- Press: 120ms. Sheet: 220ms. Motion answers a person's action.
- No entrance animations, hover lifts or count-ups. The exceptions are on a cafe's player screens (owner, 2026-12-27): the game, the voucher's drifting cafe name, the result meter filling once and the nudge on **Play again**. All stop for reduced motion.
- `prefers-reduced-motion` turns off non-essential motion.

## Voice & Content Strategy

- Plain, warm, short. Sentence case.
- A button says what it does: "Send code", "Redeem voucher". The same word follows the action through ("Redeemed").
- Errors say what happened and what to do next. No apologies.
- Banned: "Elevate", "Seamless", "Supercharge", "Unlock", "Unleash", "Game-changer", invented statistics.

## Components

| Component | Notes |
| :--- | :--- |
| Primary, secondary, danger, quiet button | Busy state keeps width and says what is happening |
| Text field, email field | Visible label above; error text below, linked to the field |
| Consent row | Unticked by default; the whole row is tappable |
| Status tag | Word plus colour: Live, Pending, Redeemed, Expired, Locked |
| Ledger table | Money right aligned in Plex Mono |
| Confirmation dialog | Names the action and its effect |
| Voucher | Cafe accent header, QR code, code in text, screen timer, staff PIN button. QR is black on white with a 4-module quiet zone and nothing over it |
| QR scanner | Camera view, typed-code field always visible and filled by a scan, one Redeem button, then the reward to hand over |
| Cafe card | Photo, name on accent, area and city, address, directions, reward, "Play here" |
| Coming Soon | Separate player and partner versions |

Brand art lives in `packages/shared/assets/brand`; apps serve small copies from their `public` folder. Both Coming Soon screens show the welcome mascot (AST-02). The near-miss retry mascot (AST-04) is not drawn yet.

## Do's and Don'ts

**Do**

- Use tokens only. No other colours.
- Test every screen at 360px wide.
- Keep one primary action per screen.

**Don't**

- Purple or indigo, gradient text, glow blobs, glass blur.
- All-caps tracked labels, 01/02/03 markers, middle-dot meta strings, arrows glued to button text.
- Coloured left stripes, emoji as icons, cards inside cards.
- Lorem ipsum or fake proof.
