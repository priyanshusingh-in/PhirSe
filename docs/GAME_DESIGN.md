# Player design

The rules the player screens answer to. Colour and type tokens are in [DESIGN.md](../DESIGN.md); this adds the game's look and why each screen is built as it is (owner, 2026-12-27).

## Who is playing

Someone standing or sitting in a cafe, one hand on the phone, waiting for an order, often in bright light, usually for the first time. They have about a minute. They want to know what they can win, how to play, and what to show at the counter.

## Rules

1. **One fact once, one action per screen.** No second countdown, no repeated instruction, no extra link competing with the main button.
2. **The prize is always visible** while playing, and so is what it takes to win it.
3. **Sharpen the goal as it gets close** (goal gradient): before the last cup, say the score it needs. Say nothing of the kind when it can no longer be reached.
4. **A miss must teach.** Each cup says which side of the line it ended on, so the next one can be better. A near miss is only ever the server's real score.
5. **Answer the thumb at once:** the button sinks, the kettle tips, the chai and the sound start with the press. Vibration is extra, never the only signal.
6. **Celebrate in proportion:** a good cup gets a cheer, a perfect one petals. Never delay the voucher.
7. **No tricks:** no fake progress, streaks, pressure timers or random near misses.
8. **Reduced motion** keeps the chai and the stream and drops hops, shakes and falling petals.

Background reading: [goal gradient in a cafe reward card](https://business.columbia.edu/sites/default/files-efs/pubfiles/1200/goalgradient.pdf), [endowed progress](https://academic.oup.com/jcr/article-abstract/32/4/504/1787425), [near misses](https://en.wikipedia.org/wiki/Near-miss_effect) (evidence is mixed; skill-based feedback is the part we rely on).

## Look

A chai stall in the brand's own thick-outline drawing style: a striped awning in the cafe's accent colour, a tiled wall, a wooden counter, a fluted cutting-chai glass and Chotu pouring. Cream `#FFF4DF`, ink `#1B120C` outlines, green `#155E4B` for actions, orange `#F28C28` only for the thumb button. Ink text on orange. Mascot art comes from `packages/shared/assets/brand`; do not draw a substitute.

## The voucher

One date, "Valid until". The cafe's name drifts across the code, which a screenshot cannot copy. No countdown: a voucher is redeemed once on the server, so a screenshot cannot be spent twice, and a second timer read as a second deadline. The staff PIN is folded away because it is the staff's task, not the customer's; opening it brings up the number pad and the fourth digit sends it.

## No clutter

- One headline on a screen: the cafe's local line where it has one, English otherwise. Never both saying the same thing.
- No text that repeats what a button, the layout or the game already shows.
- Legal links are small and at the foot of the screen.

## The journey

1. **Sign in:** what there is to win, then one Google button. The Terms and Privacy Policy links sit at the foot of the screen.
2. **Picker:** the prize, the best score today, one **Play** button. A round the server would refuse is never offered: after this player's wins for the day, or when the day's rewards are gone, the button gives way to "Come back tomorrow".
3. **Result:** a winner gets the voucher at once; **Back** goes home, where **Show my voucher** opens it again. A loser sees the gap, then **Play again** (free; a lost round costs nothing, though starting rounds is rate limited and play stops when the day's rewards are gone).
4. **The cafe's message** for players who do not win is its own text, shown under **Play again** as "From <cafe>". It is not a reward: no voucher, no code.

## Language

Owner, 2026-12-27: the screens are never purely English or purely Hindi.

- Buttons, navigation, headings that carry facts, rewards, dates and tips are English.
- The cafe picks its **Local flavour** (Hindi, Tamil, Telugu, Kannada, Malayalam, Marathi, Bengali, Gujarati, Punjabi or English only). Short street-talk lines in Latin letters appear at the emotional moments: hello, a good cup, a spill, a win, a loss. The words are in `packages/shared/src/flavour.ts`.
- A flavour line never carries a fact, is never crude, has no second meaning (no drink, body or bedroom slang), and does not address only men or only women. Native speakers have not checked the lines yet.
- One language per line. Only the consent screen and the privacy notice, which are legal texts, are offered whole in English or Hindi.

## Type

Headings, keys and the game are lettered in Baloo 2 (weight 800); small text stays in Plus Jakarta Sans.

## Playing again

Say it with the picture first. A losing result shows the score on a meter against the line that wins, the gap striped, and **Play again** carries a replay arrow. In the game, rings leave the button when a cup waits. When the day's rewards are gone, the screen says to come back tomorrow.
