// One walk through the running stack in a real browser: closed platform, Super-Admin sign-in and catalog, go live,
// then one customer loop (owner sets up and pays with a coupon, a free month is refused above 7 days left and
// claimed at 7 or fewer, customer signs in with Google, plays and wins, counter redeems, an offer by email,
// privacy: stop link, one-click unsubscribe, delete and restore). Wider flows: QA-2, QA-3.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright-core';

import { totpCode } from '../../apps/api/src/admin/totp.ts';
// Imports nothing but zod at run time, so Node can load it as it is.
import { DRIP_MS, SETTLE_MS, cupsFor, levelAfterRelease } from '../../packages/shared/src/perfect-pour.ts';
import { assertLayout, checkScreen, layoutFindings, screenshot } from './layout.mjs';

export async function smoke({ apiOrigin, playerOrigin, dashboardOrigin, admin }) {
  const status = await (await fetch(`${apiOrigin}/v1/platform/status`)).json();
  assert.equal(status.isLive, false, 'a fresh stack must be closed');

  // The installed Edge by default, so no browser has to be downloaded.
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  // Recorded all the way, saved only on failure: DOM snapshots, console and network (spec 10.1).
  await context.tracing.start({ screenshots: true, snapshots: true });
  context.setDefaultTimeout(15_000);
  const problems = [];
  // Every tab is watched, the counter's too.
  context.on('weberror', (error) => problems.push(error.error().message));
  // The app asks "who am I" while signed out, so the browser logs 4xx answers it handles itself. Server faults are not
  // expected: those fail the run. Script errors reach the page as pageerror, above.
  context.on('console', (message) => {
    if (message.type() === 'error' && !message.text().startsWith('Failed to load resource')) problems.push(`console: ${message.text()}`);
  });
  context.on('response', (response) => {
    if (response.status() >= 500) problems.push(`server error ${response.status()} from ${response.url()}`);
  });
  const page = await context.newPage();
  const heading = (name) => page.getByRole('heading', { name, exact: true }).waitFor();
  const check = (name) => checkScreen(page, { name, minTarget: 44 });

  try {
    await page.goto(playerOrigin);
    await heading(status.comingSoon.player.headline);
    await checkScreen(page, { name: 'player coming soon', minTarget: 48 });
    await page.goto(dashboardOrigin);
    await heading(status.comingSoon.partner.headline);
    await check('partner coming soon');

    // The policy pages open while the platform is closed. No price has been set yet.
    for (const [path, title] of [
      ['about', 'About PhirSe'],
      ['contact', 'Contact us'],
      ['pricing', 'Pricing'],
      ['terms', 'Terms and conditions'],
      ['refunds', 'Refunds and cancellation'],
      ['privacy', 'Privacy for cafes'],
    ]) {
      await page.goto(`${dashboardOrigin}/${path}`);
      await heading(title);
      if (path === 'pricing') await page.getByText('The price is not set yet.').waitFor();
      await check(`public ${path}`);
    }

    await page.goto(`${dashboardOrigin}/admin`);
    await heading('Sign in to Super-Admin');
    await check('admin sign-in');
    await page.getByLabel('Email').fill(admin.email);
    await page.getByLabel('Password').fill(admin.password);
    await page.getByRole('button', { name: 'Continue' }).click();

    await heading('Set up your authenticator app');
    await check('admin authenticator setup');
    const secret = (await page.locator('#signin-setup-key').innerText()).replace(/\s/g, '');
    await page.getByLabel('Code', { exact: true }).fill(await totpCode(secret, Date.now()));
    await page.getByRole('button', { name: 'Confirm code' }).click();
    await page.getByLabel('I have saved these codes').check();
    await page.getByRole('button', { name: 'Continue to Super-Admin' }).click();
    await heading('Launch gate');
    await check('admin launch gate');

    let reads = 0;
    page.on('request', (request) => {
      if (request.method() === 'GET' && new URL(request.url()).pathname === '/v1/admin/games') reads += 1;
    });
    await page.getByRole('link', { name: 'Game catalog' }).click();
    await heading('Register a game');
    // The page once asked for this list without end.
    await page.waitForTimeout(3000);
    assert.equal(reads, 1, 'the catalog is read once');

    const form = page.getByRole('region', { name: 'Register a game' });
    await form.getByLabel('Id').fill('chai-catch');
    await form.getByLabel('Name').fill('Chai Catch');
    await form.getByRole('button', { name: 'Register game' }).click();
    await form.getByRole('status').filter({ hasText: 'Registered.' }).waitFor();

    const panel = page.getByRole('region', { name: 'Chai Catch' });
    await panel.getByLabel('Turn this game on').check();
    await panel.getByRole('button', { name: 'Save changes' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Turn on' }).click();
    await panel.getByRole('status').filter({ hasText: 'Saved.' }).waitFor();
    await panel.getByText('On', { exact: true }).waitFor();
    await check('admin game catalog');

    await customerLoop({ page, apiOrigin, playerOrigin, dashboardOrigin });

    assertLayout();
    assert.deepEqual(problems, [], 'no page may throw');
  } catch (error) {
    const results = (name) => fileURLToPath(new URL(`./test-results/${name}`, import.meta.url));
    const shot = results('smoke-failure.png');
    const trace = results('smoke-trace.zip');
    await page.screenshot({ path: shot, fullPage: true }).catch(() => {});
    await context.tracing.stop({ path: trace }).catch(() => {});
    console.error(`page: ${page.url()}\nscreenshot: ${shot}\ntrace: ${trace}\npage errors: ${problems.join(' | ') || 'none'}\nlayout findings: ${layoutFindings().join(' | ') || 'none'}`);
    throw error;
  } finally {
    await browser.close();
  }
}

const PLAYER_EMAIL = 'player@example.com';

/** The same link `redeemLink` in packages/shared builds; that module imports others Node cannot resolve. */
const redeemLink = (origin, code) => `${origin}/redeem#code=${code}`;

/** The newest message the mock providers were asked to send. */
async function sent(apiOrigin, provider) {
  const outbox = await (await fetch(`${apiOrigin}/v1/dev/outbox`)).json();
  const entry = outbox.findLast((item) => item.provider === provider);
  assert.ok(entry, `nothing was sent by ${provider}`);
  return entry.body;
}

/** Continue with Google in the mock mode: the mock page asks for an email, and the callback signs the player in and returns to `backTo`. */
async function signInWithGoogle(page, email, backTo) {
  await page.getByRole('link', { name: 'Continue with Google' }).click();
  await page.waitForURL((url) => url.pathname === '/v1/dev/google');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await page.waitForURL((url) => url.pathname === backTo);
}

/** The body of the newest offer email: its text (with the stop link) and its headers (List-Unsubscribe). */
async function offerEmail(apiOrigin) {
  const outbox = await (await fetch(`${apiOrigin}/v1/dev/outbox`)).json();
  const offer = outbox.findLast((item) => item.provider === 'email' && item.body.text.includes('/privacy#token='));
  assert.ok(offer, 'the offer email carries a stop link');
  return offer.body;
}

/** The stop token: the stop link in the offer's text carries it after `#token=`. */
const stopTokenOf = (offer) => /\/privacy#token=(\S+)/.exec(offer.text)?.[1];

/** Draw the same player screen again in Hindi, check it, and go back. */
async function checkInHindi(page, name) {
  await page.evaluate(() => sessionStorage.setItem('phirse_language', 'hi'));
  await page.reload();
  await page.locator('h1').waitFor();
  await page.locator('html[lang="hi"]').waitFor({ state: 'attached' });
  await checkScreen(page, { name: `${name} (Hindi)`, minTarget: 48 });
  await page.evaluate(() => sessionStorage.removeItem('phirse_language'));
  await page.reload();
  await page.locator('h1').waitFor();
}

/** How long to hold so the cup ends on its line. */
function holdFor(cup) {
  let holdMs = 1;
  while (levelAfterRelease(cup, holdMs, DRIP_MS) < cup.target) holdMs += 1;
  return holdMs;
}

async function customerLoop({ page, apiOrigin, playerOrigin, dashboardOrigin }) {
  const heading = (name) => page.getByRole('heading', { name, exact: true }).waitFor();
  const saved = (scope) => scope.getByRole('status').filter({ hasText: 'Saved.' }).waitFor();

  // Pricing, coupons and the launch switch have their own screens and tests; here the admin session calls the API.
  const pricing = await page.request.post(`${dashboardOrigin}/v1/admin/pricing`, { data: { planPaise: 99900 } });
  assert.equal(pricing.status(), 201, await pricing.text());
  // Half off for the first payment, and 100% off for the free claim (the price goes below Rs 1).
  const expiresOn = new Date(Date.now() + 90 * 86_400_000).toISOString().slice(0, 10);
  for (const [code, percentOff] of [
    ['SMOKEHALF', 50],
    ['SMOKEFREE', 100],
  ]) {
    const created = await page.request.post(`${dashboardOrigin}/v1/admin/coupons`, {
      data: { code, percentOff, startsOn: null, expiresOn, maxUses: 5 },
    });
    assert.equal(created.status(), 201, await created.text());
  }
  const live = await page.request.patch(`${dashboardOrigin}/v1/admin/platform/config`, { data: { isPlatformLive: true } });
  assert.equal(live.status(), 200, await live.text());

  for (const [path, title] of [
    ['pricing', 'Pricing'],
    ['coupons', 'Coupons'],
    ['integrations', 'AI and integrations'],
  ]) {
    await page.goto(`${dashboardOrigin}/admin/${path}`);
    await heading(title);
    await checkScreen(page, { name: `admin ${path}`, minTarget: 44 });
  }

  await page.goto(`${dashboardOrigin}/pricing`);
  await page.getByText('₹999.00 a month for each cafe.').waitFor();

  // The cafe owner.
  await page.goto(`${dashboardOrigin}/forgot-password`);
  await heading('Reset your password');
  await checkScreen(page, { name: 'partner forgot password', minTarget: 44 });
  await page.goto(`${dashboardOrigin}/register`);
  await heading('Register your cafe');
  await checkScreen(page, { name: 'partner register', minTarget: 44 });
  await page.getByLabel('Cafe name').fill('Smoke Cafe');
  await page.getByLabel(/^Player address/).fill('smoke-cafe');
  await page.getByLabel('Email').fill('owner@example.com');
  await page.getByLabel(/^Password/).fill('smoke-owner-password');
  await page.getByRole('button', { name: 'Create account' }).click();
  await heading('Your cafe');
  await checkScreen(page, { name: 'dashboard cafe page', minTarget: 44 });

  // The mail is a sentence and then the link: take the link out of it.
  const link = new URL((await sent(apiOrigin, 'email')).text.match(/https?:\/\/\S+/u)?.[0] ?? '');
  await page.goto(`${dashboardOrigin}${link.pathname}${link.hash}`);
  await page.getByRole('status').filter({ hasText: 'Email confirmed.' }).waitFor();
  await page.getByRole('link', { name: 'Continue' }).click();
  // Nobody can play until the plan is paid. The first payment uses a coupon: the price is checked and shown before the
  // payment window opens. The mock payment stands in for Razorpay.
  await page.getByRole('link', { name: 'Pay now', exact: true }).click();
  await page.getByLabel('Coupon code (optional)', { exact: true }).fill('smokehalf');
  await page.getByRole('button', { name: 'Check price' }).click();
  const price = page.getByLabel('Price', { exact: true });
  await price.getByText('Coupon SMOKEHALF').waitFor();
  await page.getByRole('button', { name: 'Pay ₹499.50 with Razorpay' }).click();
  await page.getByRole('button', { name: 'Pay now (test)' }).click();
  await page.getByRole('status').filter({ hasText: 'Test payment done.' }).waitFor();
  await page.getByText(/^Paid until /).waitFor();
  await checkScreen(page, { name: 'partner billing', minTarget: 44 });

  // Thirty days are left now: the form is closed until "Pay early". A free month is refused: the page says so, and the
  // server refuses the claim too.
  await page.getByRole('button', { name: 'Pay early' }).click();
  await page.getByLabel('Coupon code (optional)', { exact: true }).fill('SMOKEFREE');
  await page.getByRole('button', { name: 'Check price' }).click();
  await price.getByText('Coupon SMOKEFREE').waitFor();
  await page.getByText('A free month can be claimed when your plan has 7 days or less left').waitFor();
  assert.equal(await page.getByRole('button', { name: 'Claim a free month' }).count(), 0);
  const refused = await page.request.post(`${dashboardOrigin}/v1/owner/billing/subscribe`, {
    data: { couponCode: 'SMOKEFREE', expectedFinalPaise: 0 },
  });
  assert.equal(refused.ok(), false, 'a free claim with more than 7 days left is refused');
  assert.match(await refused.text(), /can be claimed only when 7 days or fewer are left/);

  await page.getByRole('link', { name: 'Your cafe' }).click();
  await page.getByLabel('Staff PIN (4 digits)').fill('4821');
  await page.getByRole('button', { name: 'Save cafe' }).click();
  await saved(page);

  await page.getByRole('link', { name: 'Games' }).click();
  const game = page.getByRole('region', { name: 'Perfect Pour' });
  await game.getByLabel('Reward', { exact: true }).fill('Free chai');
  await game.getByLabel('Offer this game').check();
  await game.getByLabel(/^Days a voucher stays valid/).fill('3');
  await game.getByRole('button', { name: 'Save game' }).click();
  await saved(game);
  await checkScreen(page, { name: 'partner games', minTarget: 44 });

  // The customer signs in with Google, then agrees at the cafe.
  await page.goto(`${playerOrigin}/smoke-cafe`);
  await heading('Play and win');
  await checkScreen(page, { name: 'player sign-in', minTarget: 48 });
  await signInWithGoogle(page, PLAYER_EMAIL, '/smoke-cafe');
  await heading('One thing first');
  await checkScreen(page, { name: 'player consent (English)', minTarget: 48 });
  await page.getByRole('button', { name: 'हिन्दी', exact: true }).click();
  await checkScreen(page, { name: 'player consent (Hindi)', minTarget: 48 });
  // The whole Hindi screen is in Hindi, the button included.
  await page.getByRole('button', { name: 'जारी रखें', exact: true }).waitFor();
  await page.getByRole('heading', { name: 'पहले एक ज़रूरी बात', exact: true }).waitFor();
  await page.getByRole('button', { name: 'English', exact: true }).click();
  await page.getByLabel(/offers and voucher updates from Smoke Cafe/).check();
  await page.getByLabel(/18/).check();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await heading('Ready to play?');
  await checkScreen(page, { name: 'player game picker', minTarget: 48 });
  await checkInHindi(page, 'player game picker');
  await heading('Ready to play?');

  // Played at a phone's size, as customers will.
  await page.setViewportSize({ width: 390, height: 844 });

  const started = page.waitForResponse((response) => response.url().endsWith('/v1/play/sessions/start'));
  await page.getByRole('button', { name: 'Play Perfect Pour' }).click();
  const session = await (await started).json();
  const canvas = page.getByRole('button', { name: 'Hold to pour, let go at the line' });
  await canvas.waitFor();
  await screenshot(page, 'player game');
  for (const cup of cupsFor(session.seed, session.config)) {
    // Timed inside the page, and by busy waiting: driver calls and timers run late enough to spoil a pour.
    await canvas.evaluate(
      (element, holdMs) => {
        const space = (type) => element.dispatchEvent(new KeyboardEvent(type, { code: 'Space' }));
        // The clock starts before the press, as the game's does: the first press also opens the audio device.
        const end = performance.now() + holdMs;
        space('keydown');
        while (performance.now() < end);
        space('keyup');
      },
      // A few ms past the line: three exact cups are what the server rejects as a script.
      holdFor(cup) + 15,
    );
    await page.waitForTimeout(SETTLE_MS + 200);
  }
  await heading('Free chai');
  await checkScreen(page, { name: 'player voucher', minTarget: 48 });
  // Three days, counting the day it was won: the last one is two days ahead in India.
  const lastDay = new Date(Date.now() + 5.5 * 3_600_000 + 2 * 86_400_000).getUTCDate();
  await page.getByText(new RegExp(`^Valid until ${lastDay}\\b`)).waitFor();
  await checkInHindi(page, 'player voucher');
  const code = await page.locator('.voucher-code').innerText();

  // The counter: a signed-out staff member opens a redeem link and must still have the code after signing in.
  // The test builds the link itself; the QR image and the camera are not read.
  // The customer's voucher stays open in its own tab while the counter works in another.
  const counter = await page.context().newPage();
  const counterHeading = (name) => counter.getByRole('heading', { name, exact: true }).waitFor();
  await counter.goto(dashboardOrigin);
  await counter.getByRole('button', { name: 'Sign out' }).click();
  await counterHeading('Sign in to your cafe');
  await checkScreen(counter, { name: 'partner sign-in', minTarget: 44 });
  await counter.goto(redeemLink(dashboardOrigin, code));
  await counter.getByLabel('Email').fill('owner@example.com');
  await counter.getByLabel('Password', { exact: true }).fill('smoke-owner-password');
  await counter.getByRole('button', { name: 'Sign in' }).click();
  await counterHeading('Redeem a voucher');
  await checkScreen(counter, { name: 'dashboard redeem', minTarget: 44 });
  assert.equal(await counter.getByLabel('Voucher code').inputValue(), code);
  await counter.getByRole('button', { name: 'Redeem', exact: true }).click();
  await counter.getByRole('status').filter({ hasText: 'Hand over: Free chai' }).waitFor();
  await counter.close();

  // The open voucher notices on its own, and Done leaves it.
  await page.bringToFront();
  await page.getByRole('status').filter({ hasText: 'Redeemed. Enjoy!' }).waitFor();
  await checkScreen(page, { name: 'player redeemed voucher', minTarget: 48 });
  await page.getByRole('button', { name: 'Done', exact: true }).click();
  await heading('Ready to play?');

  // An offer goes through the local queue, by email, to the one player who agreed.
  await page.goto(dashboardOrigin);
  await page.getByRole('link', { name: 'Offers' }).click();
  await page.getByRole('button', { name: 'Rainy day chai' }).click();
  await page.getByRole('button', { name: 'Check recipients' }).click();
  await page.getByRole('button', { name: /^Send to \d+ (person|people)$/ }).click();
  await page.getByText('Your offer is on its way.').waitFor();
  const offers = page.getByRole('region', { name: 'Sent offers' });
  for (let tries = 0; tries < 20 && !(await offers.getByText('1 sent').isVisible()); tries += 1) {
    await page.waitForTimeout(1000);
    await page.getByRole('button', { name: 'Refresh' }).click();
  }
  await offers.getByText('1 sent').waitFor();
  await checkScreen(page, { name: 'partner offers', minTarget: 44 });

  await page.getByRole('link', { name: 'Analytics' }).click();
  await page.getByRole('region', { name: 'Funnel' }).getByText('Rewards redeemed').waitFor();
  await checkScreen(page, { name: 'partner analytics', minTarget: 44 });

  await page.goto(`${playerOrigin}/smoke-cafe`);
  await heading('Ready to play?');

  await directoryLoop({ page, apiOrigin, playerOrigin, dashboardOrigin });
}

/** The cafe gets listed and prints its poster; the customer browses, joins a second cafe and logs out. */
async function directoryLoop({ page, apiOrigin, playerOrigin, dashboardOrigin }) {
  const heading = (name) => page.getByRole('heading', { name, exact: true }).waitFor();

  await page.goto(`${dashboardOrigin}/admin/cities`);
  await page.getByLabel('New city').fill('Pune');
  await page.getByRole('button', { name: 'Add city' }).click();
  await page.getByText('0 cafes').waitFor();
  await checkScreen(page, { name: 'admin cities', minTarget: 44 });

  await page.goto(dashboardOrigin);
  await heading('Your cafe');
  await page.getByLabel('City').selectOption({ label: 'Pune' });
  await page.getByLabel('Full address').fill('12 MG Road');
  await page.getByRole('button', { name: 'Save cafe' }).click();
  await page.getByRole('status').filter({ hasText: 'Saved.' }).waitFor();

  // Any picture will do: the poster's own icon size is enough to shrink and upload.
  const picture = await page.screenshot({ clip: { x: 0, y: 0, width: 300, height: 200 } });
  await page.getByLabel('Choose a photo').setInputFiles({ name: 'cafe.png', mimeType: 'image/png', buffer: picture });
  await page.getByRole('status').filter({ hasText: 'Photo saved.' }).waitFor();

  await page.getByRole('link', { name: 'QR and posters' }).click();
  const saved = async (button) => {
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: button }).click();
    return readFile(await (await download).path());
  };
  const pdf = await saved('A4 wall poster (PDF)');
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.ok(pdf.length > 20_000, 'the poster holds the drawing');
  assert.equal((await saved('QR only (PNG)')).subarray(1, 4).toString(), 'PNG');
  assert.match((await saved('QR only (SVG)')).toString(), /<svg/);
  await checkScreen(page, { name: 'partner posters', minTarget: 44 });

  // A second cafe, set up over the API. This replaces the owner's cookie, which is no longer needed.
  const post = async (path, data, method = 'post') => {
    const response = await page.request[method](`${dashboardOrigin}/v1/owner${path}`, { data });
    assert.ok(response.ok(), await response.text());
    return response.json();
  };
  await post('/auth/register', {
    cafeName: 'Second Cafe',
    slug: 'second-cafe',
    email: 'second@example.com',
    password: 'smoke-owner-password',
  });
  const token = (await sent(apiOrigin, 'email')).text.split('#token=')[1];
  await post('/auth/verify-email', { token });
  await post('/games/perfect-pour', { isEnabled: true, rewardTitle: 'Free bun' }, 'patch');
  // Unpaid, so no days are left: the free month is accepted and the cafe is listed.
  const quote = await post('/billing/quote', { couponCode: 'SMOKEFREE' });
  assert.equal(quote.method, 'FREE');
  assert.equal(quote.finalPaise, 0);
  const claimed = await post('/billing/subscribe', { couponCode: 'SMOKEFREE', expectedFinalPaise: quote.finalPaise });
  assert.equal(claimed.kind, 'extended');

  await page.goto(playerOrigin);
  await heading('Cafes to play at');
  await page.getByText('Win: Free chai').waitFor();
  await checkScreen(page, { name: 'player directory', minTarget: 48 });
  assert.equal(await page.getByText('Show more cafes').isVisible(), false, 'one cafe has no next page');
  await page.getByLabel('Search by cafe name').fill('nothing like this');
  await page.getByText('No cafe matches yet.').waitFor();
  await page.getByLabel('Search by cafe name').fill('smoke');
  await page.getByLabel('City').selectOption({ label: 'Pune' });
  // The list redraws as the filters apply, so find, scroll and check the photo in one step (it loads lazily).
  await page.waitForFunction(() => {
    const photo = document.querySelector('img.cafe-photo');
    photo?.scrollIntoView();
    return photo?.naturalWidth > 0;
  });
  await page.getByRole('link', { name: 'Play here' }).click();
  await heading('Ready to play?');

  // Log out first, so the second cafe asks for Google again, then the player's own consent there.
  await page.goto(playerOrigin);
  await page.getByRole('button', { name: 'Log out' }).click();
  await page.getByRole('button', { name: 'Log out' }).waitFor({ state: 'hidden' });
  await page.goto(`${playerOrigin}/second-cafe`);
  await heading('Play and win');
  await signInWithGoogle(page, PLAYER_EMAIL, '/second-cafe');
  await heading('One thing first');
  await page.getByLabel(/18/).check();
  await page.getByRole('button', { name: 'Continue', exact: true }).click();
  await heading('Ready to play?');

  await page.goto(playerOrigin);
  await page.getByRole('button', { name: 'Log out' }).click();
  await page.getByRole('button', { name: 'Log out' }).waitFor({ state: 'hidden' });

  await privacyLoop({ page, apiOrigin, playerOrigin, dashboardOrigin });
}

/** The privacy page keeps working with the platform closed: the contact, the stop links (page and one-click), and account deletion and restore. */
async function privacyLoop({ page, apiOrigin, playerOrigin, dashboardOrigin }) {
  const heading = (name) => page.getByRole('heading', { name, exact: true }).waitFor();

  await page.goto(`${dashboardOrigin}/admin/cafes`);
  const cafe = page.getByRole('listitem', { name: 'Second Cafe' });
  await cafe.getByRole('button', { name: 'Suspend' }).click();
  await cafe.getByRole('button', { name: 'Yes, suspend' }).click();
  await cafe.getByRole('button', { name: 'Activate' }).click();
  await cafe.getByRole('button', { name: 'Suspend' }).waitFor();
  await checkScreen(page, { name: 'admin cafes', minTarget: 44 });

  await page.goto(`${dashboardOrigin}/admin/campaigns`);
  await page.getByText('Nothing is waiting.').waitFor();
  await checkScreen(page, { name: 'admin campaigns', minTarget: 44 });

  await page.goto(`${dashboardOrigin}/admin`);
  await page.getByLabel(/^Grievance officer name/).fill('ByteFwd Support');
  await page.getByLabel('Grievance officer email').fill('hello@bytefwd.tech');
  await page.getByRole('button', { name: 'Save text' }).click();
  await page.getByRole('status').filter({ hasText: 'Saved.' }).waitFor();
  const closed = await page.request.patch(`${dashboardOrigin}/v1/admin/platform/config`, { data: { isPlatformLive: false } });
  assert.equal(closed.status(), 200, await closed.text());

  // The offer email (sent with the platform open) carries the stop link in its text and the same one-click link in its
  // List-Unsubscribe header. Mail clients POST that link with no session, so the test does the same.
  const offer = await offerEmail(apiOrigin);
  const token = stopTokenOf(offer);
  assert.equal(offer.headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');
  // The header is PLAYER_ORIGIN + /v1/privacy/unsubscribe/<token> (the player dev server proxies /v1). Used verbatim.
  const unsubscribeUrl = offer.headers['List-Unsubscribe'].slice(1, -1);
  assert.equal(unsubscribeUrl, `${playerOrigin}/v1/privacy/unsubscribe/${token}`);
  // Whether the consent log holds an opt-out yet, read through the admin API.
  const optedOut = async () => {
    const response = await page.request.get(`${dashboardOrigin}/v1/admin/compliance/logs?kind=consent&page=1`);
    assert.ok(response.ok(), await response.text());
    return JSON.stringify(await response.json()).includes('OPT_OUT');
  };
  // Opening the link stops nothing: it redirects to the privacy page.
  const opened = await fetch(unsubscribeUrl, { redirect: 'manual' });
  assert.equal(opened.status, 302, 'opening the one-click link redirects');
  const landing = new URL(opened.headers.get('location'));
  assert.equal(landing.pathname, '/privacy');
  assert.ok(landing.hash.startsWith('#token='), 'the redirect carries the token to the privacy page');
  assert.equal(await optedOut(), false, 'opening the link stops nothing');
  // The one-click POST stops the offers.
  const stopped = await fetch(unsubscribeUrl, { method: 'POST' });
  assert.equal(stopped.status, 200, await stopped.text());
  assert.equal(await optedOut(), true, 'the one-click stop is in the consent log');

  // The stop link works for the customer, then for anyone holding it with no session at all.
  const stopWith = async (stopToken) => {
    await page.goto(`${playerOrigin}/privacy#token=${stopToken}`);
    // Only the hash changes between links, so reload: the page reads its token once, when it loads.
    await page.reload();
    await page.getByRole('button', { name: 'Stop all messages' }).click();
  };
  await stopWith(token);
  await page.getByRole('status').filter({ hasText: 'Done. We will not send you offers.' }).waitFor();

  // The stop is in the consent log, shown to Super-Admin without the player's details.
  await page.goto(`${dashboardOrigin}/admin/compliance`);
  await page.getByRole('region', { name: 'Consent log' }).getByText('OPT_OUT').waitFor();
  await checkScreen(page, { name: 'admin compliance', minTarget: 44 });

  await page.context().clearCookies();
  await stopWith('not-ours');
  await page.getByRole('alert').filter({ hasText: 'This link is not valid' }).waitFor();
  await stopWith(token);
  await page.getByRole('status').filter({ hasText: 'Done. We will not send you offers.' }).waitFor();

  // The contact is on the page without a session; the account part asks for Google first.
  await page.goto(playerOrigin);
  await page.getByRole('link', { name: 'Privacy' }).click();
  await heading('Grievance Officer');
  await page.getByText('ByteFwd Support').waitFor();
  await checkScreen(page, { name: 'player privacy', minTarget: 48 });
  await page.getByRole('button', { name: 'हिन्दी', exact: true }).click();
  await checkScreen(page, { name: 'player privacy (Hindi)', minTarget: 48 });
  await page.getByRole('button', { name: 'English', exact: true }).click();
  await signInWithGoogle(page, PLAYER_EMAIL, '/privacy');

  // Delete: a confirm step, then the 30-day wait; the session ends.
  await page.getByRole('button', { name: 'Delete my account', exact: true }).click();
  await page.getByRole('button', { name: 'Yes, delete my account' }).click();
  await page.getByRole('status').filter({ hasText: 'set for deletion' }).waitFor();

  // Signing in during the wait asks before anything comes back; Restore brings the account back.
  await page.goto(`${playerOrigin}/privacy`);
  await signInWithGoogle(page, PLAYER_EMAIL, '/privacy');
  await page.getByText(/Your account will be deleted on .+\. Restore it\?/).waitFor();
  await page.getByRole('button', { name: 'Restore my account', exact: true }).click();
  await page.getByRole('button', { name: 'Delete my account', exact: true }).waitFor();
}
