# Tasks

Briefs for planned work. [PROGRESS.md](PROGRESS.md) is the tracker; tick it when a task's checks pass. Status is `OPEN`, `IN PROGRESS` or `DONE`.

---

### A-016 · Player: redraw the Perfect Pour game

Status: DONE, then redrawn the same day (owner, 2026-12-27): the owner asked for a production-grade game. The kulhad and the no-new-images rule below no longer apply; [GAME_DESIGN.md](GAME_DESIGN.md) is the current design. Seen at 360×640 in Chromium and WebKit with a mocked API. Tracker: P1-9 (game part).

**Goal:** the game looks and feels like pouring chai into a kulhad (a small clay cup), shows the score of every cup, and can be left. Flat style from `DESIGN.md`. Scoring does not change.

**Facts:**
- The game is `apps/player/src/games/perfect-pour.ts`, a 320×400 canvas. Today it draws a brown rectangle, a black box, a thin bar and a target line.
- The scoring maths is in `packages/shared/src/perfect-pour.ts`. The server uses the same functions, so do not edit it. A round is 3 cups.
- Owner (2026-12-27): flat richer art drawn in the canvas; no Godot, no 3D renders, no new image files, no new packages.
- Leaving a round is safe for the server: `startRound` (`apps/api/src/play/rounds.ts`) creates a new session without looking for an unfinished one, and only a completed round counts attempts or rewards. Starts are limited to 30 per 10 minutes per player.
- `tests/fullstack/smoke.mjs` plays through the accessibility name `Hold to pour, let go just before the line` (role `button`) with Space `keydown`/`keyup` and waits `SETTLE_MS + 200` between cups.

**Work:**
1. Put drawing code in `src/games/perfect-pour-draw.ts`; the game file keeps input, timing and state. Keep the 320×400 size and `devicePixelRatio` handling. Draw:
   - a kulhad as a cutaway, wider at the top: clay walls `#C86D1F`, outline `#18181B`, empty inside `#FFFFFF`. Chai level maps linearly to height (0 = inside bottom, 1 = rim), never to volume;
   - chai `#8F4A0E` with a slightly moving surface while pouring and settling;
   - a kettle that tips while held, a stream to the chai surface, a thin tail during `DRIP_MS`;
   - the target line in `options.accent` with a `#18181B` edge on both sides;
   - two or three steam strokes (`#8A877E`), and spilled chai over the rim when the level is above 1.
2. Three cup slots at the top; a finished cup shows its points, the current one has a thicker outline.
3. After each release, show large in the canvas the points and one word for the whole settle pause. The `role="status"` paragraph says both, for example `Great, 86 points`. The word choice is an exported pure function.

   | In this order | en | hi |
   | :-- | :-- | :-- |
   | level after `DRIP_MS` above 1 | Overflow | छलक गया |
   | 95 or more | Perfect | बिल्कुल सही |
   | 80 or more | Great | बहुत बढ़िया |
   | 50 or more | Good | अच्छा |
   | otherwise | Missed | चूक गए |

4. Under the canvas: `Average 80 or more to win` / `जीतने के लिए औसत 80 या ज़्यादा`, the number from `winScoreFor(perfectPourConfigSchema.parse(options.config))`. After the second cup also show the average so far.
5. Keep `blip` and `buzz`; add a second higher `blip` for Perfect.
6. With `prefers-reduced-motion`: no steam, surface movement or kettle tilt animation; fill and stream still move. No shake, confetti, count-up or entrance animation.
7. `styles.css`: `.game-canvas` grows to the column width keeping its shape, with a `max-width` that keeps canvas and text visible at 360×640.
8. `cafe.ts`, `play()`: a `copy.back` link button on the `playing` screen that calls `handle.destroy()` then `reload()`. No result is sent.
9. Keep the pointer and Space behaviour, settle and maximum hold timing, `onFinish({ pours })` and the canvas `aria-label`.

**Checks:**
- Before changing anything, record the test count and `check:budget` total in `apps/player`.
- New `src/games/perfect-pour.test.ts`: the word for overflow, 100, 95, 94, 80, 79, 50, 49, 0; the goal line for the three difficulties in both languages; three Space pours with fake timers call `onFinish` once; a press inside the settle pause adds no pour; `destroy()` mid-hold never calls `onFinish`.
- `cafe.test.ts`: Back removes the game, returns to the picker and sends no complete request.
- See the settle, Back and overflow-order tests fail on broken code.
- `apps/player`: typecheck, lint, test, build, `check:budget` (limit 150 KB gzipped). Root: `node tooling/anti-slop/gate.mjs`. `tests/fullstack` smoke.
- Look at it at 360×640: before the first pour, mid-pour, after a Great cup, after an overflow, in Hindi, and with reduced motion. Show the owner the screenshots before starting A-017.

---

### A-017 · Player: picker, result and voucher screens

Status: DONE (2026-12-27), as designed in [GAME_DESIGN.md](GAME_DESIGN.md), which replaces the layout steps below (and adds the local flavour and fewer taps). Tracker: P1-9 (screens part).

**Goal:** the screens before and after the game look designed: one clear action each, score and reward easy to read outdoors.

**Facts:** `apps/player/src/cafe.ts` draws one screen at a time with `el()` and `show()` (`src/dom.ts`); `src/voucher.ts` draws the voucher. Keep headings, button labels, `data-screen` names and labels: tests find things by them. New text needs `en` and `hi`. Tokens only.

**Work:**
1. Picker: each game card shows name (22px, 700), description, the reward as the most visible line (`#C86D1F` fill, `#18181B` text, 6px radius) and a full-width primary button. The best-score pill gets a `var(--control)` border.
2. Lost and sold out: heading, the score as a display-size figure, one line `Today's best: Y` / `आज का सबसे अच्छा स्कोर: Y` (these two replace `copy.result`), the cafe's `consolationText` in a panel when set, then a full-width primary button in the lower third at 360×640. No new mascot art (the retry mascot AST-04 is not drawn).
3. Active voucher: show `/art/chotu-celebrate.webp`, at most 96px high with empty `alt`, above the title. The whole QR code (with its quiet zone) and the voucher code stay visible at 360×640 without scrolling; shrink or drop the mascot if not. Redeem and share buttons are full width.
4. `.error` uses `var(--danger)`. The watermark joins cafe names with `\u2003`, not a middle dot (`DESIGN.md` bans it).
5. Targets at least 48px, no sideways scroll at 360px.

**Checks:**
- `cafe.test.ts`: lost with and without `consolationText`, near miss heading, sold out has Back and no Play again, the figure shows the server's score, the picker shows the reward.
- `voucher.test.ts`: the mascot only on an active voucher; no `·` in the watermark.
- See the sold-out and redeemed-mascot tests fail on broken code.
- The same commands as A-016, and screenshots of picker, lost, sold out and voucher at 360×640, plus lost and voucher in Hindi.
