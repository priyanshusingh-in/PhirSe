// One walk through the running stack in a real browser: closed platform, Super-Admin sign-in and catalog, go live,
// then one customer loop (owner sets up, customer verifies, plays and wins, counter redeems). Wider flows: QA-2, QA-3.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright-core';

import { totpCode } from '../../apps/api/src/admin/totp.ts';
// Imports nothing but zod at run time, so Node can load it as it is.
import { DRIP_MS, SETTLE_MS, cupsFor, levelAfterRelease } from '../../packages/shared/src/perfect-pour.ts';

export async function smoke({ apiOrigin, playerOrigin, dashboardOrigin, admin }) {
  const status = await (await fetch(`${apiOrigin}/v1/platform/status`)).json();
  assert.equal(status.isLive, false, 'a fresh stack must be closed');

  // The installed Edge by default, so no browser has to be downloaded.
  const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
  const context = await browser.newContext();
  // Recorded all the way, saved only on failure: DOM snapshots, console and network (spec 10.1).
  await context.tracing.start({ screenshots: true, snapshots: true });
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);
  const problems = [];
  page.on('pageerror', (error) => problems.push(error.message));
  const heading = (name) => page.getByRole('heading', { name, exact: true }).waitFor();

  try {
    await page.goto(playerOrigin);
    await heading(status.comingSoon.player.headline);
    await page.goto(dashboardOrigin);
    await heading(status.comingSoon.partner.headline);

    await page.goto(`${dashboardOrigin}/admin`);
    await heading('Sign in to Super-Admin');
    await page.getByLabel('Email').fill(admin.email);
    await page.getByLabel('Password').fill(admin.password);
    await page.getByRole('button', { name: 'Continue' }).click();

    await heading('Set up your authenticator app');
    const secret = (await page.locator('#signin-setup-key').innerText()).replace(/\s/g, '');
    await page.getByLabel('Code', { exact: true }).fill(await totpCode(secret, Date.now()));
    await page.getByRole('button', { name: 'Confirm code' }).click();
    await page.getByLabel('I have saved these codes').check();
    await page.getByRole('button', { name: 'Continue to Super-Admin' }).click();
    await heading('Launch gate');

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

    await customerLoop({ page, apiOrigin, playerOrigin, dashboardOrigin });

    assert.deepEqual(problems, [], 'no page may throw');
  } catch (error) {
    const results = (name) => fileURLToPath(new URL(`./test-results/${name}`, import.meta.url));
    const shot = results('smoke-failure.png');
    const trace = results('smoke-trace.zip');
    await page.screenshot({ path: shot, fullPage: true }).catch(() => {});
    await context.tracing.stop({ path: trace }).catch(() => {});
    console.error(`page: ${page.url()}\nscreenshot: ${shot}\ntrace: ${trace}\npage errors: ${problems.join(' | ') || 'none'}`);
    throw error;
  } finally {
    await browser.close();
  }
}

/** The same link `redeemLink` in packages/shared builds; that module imports others Node cannot resolve. */
const redeemLink = (origin, code) => `${origin}/redeem#code=${code}`;

/** The newest message the mock providers were asked to send. */
async function sent(apiOrigin, provider) {
  const outbox = await (await fetch(`${apiOrigin}/v1/dev/outbox`)).json();
  const entry = outbox.findLast((item) => item.provider === provider);
  assert.ok(entry, `nothing was sent by ${provider}`);
  return entry.body;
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

  // Pricing and the launch switch have their own screens and tests; here the admin session calls the API.
  const pricing = await page.request.post(`${dashboardOrigin}/v1/admin/pricing`, {
    data: {
      basePlanPaise: 99900,
      proPlanPaise: 199900,
      baseOtpQuota: 500,
      proOtpQuota: 2000,
      otpOveragePaise: 25,
      whatsappMarketingPaise: 90,
    },
  });
  assert.equal(pricing.status(), 201, await pricing.text());
  const live = await page.request.patch(`${dashboardOrigin}/v1/admin/platform/config`, { data: { isPlatformLive: true } });
  assert.equal(live.status(), 200, await live.text());

  // The cafe owner.
  await page.goto(`${dashboardOrigin}/register`);
  await heading('Register your cafe');
  await page.getByLabel('Cafe name').fill('Smoke Cafe');
  await page.getByLabel(/^Cafe address/).fill('smoke-cafe');
  await page.getByLabel('Email').fill('owner@example.com');
  await page.getByLabel(/^Password/).fill('smoke-owner-password');
  await page.getByRole('button', { name: 'Create account' }).click();
  await heading('Your cafe');

  const link = new URL((await sent(apiOrigin, 'email')).text);
  await page.goto(`${dashboardOrigin}${link.pathname}${link.hash}`);
  await page.getByRole('status').filter({ hasText: 'Email confirmed.' }).waitFor();
  await page.getByRole('link', { name: 'Continue' }).click();
  // Nobody can play until the plan is paid; the mock payment stands in for Razorpay.
  await page.getByRole('link', { name: 'Pay now' }).click();
  await page.getByRole('button', { name: /for a month of Base$/ }).click();
  await page.getByRole('button', { name: 'Pay now (test)' }).click();
  await page.getByText(/^Base plan, paid until/).waitFor();
  await page.getByLabel('Add money, in rupees').fill('100');
  await page.getByRole('button', { name: 'Add money', exact: true }).click();
  await page.getByRole('button', { name: 'Pay now (test)' }).click();
  await page.getByRole('heading', { name: 'Wallet: ₹100.00' }).waitFor();
  await page.getByRole('link', { name: 'Your cafe' }).click();
  await page.getByLabel('Staff PIN (4 digits)').fill('4821');
  await page.getByRole('button', { name: 'Save cafe' }).click();
  await saved(page);

  await page.getByRole('link', { name: 'Games' }).click();
  const game = page.getByRole('region', { name: 'Perfect Pour' });
  await game.getByLabel('Reward', { exact: true }).fill('Free chai');
  await game.getByLabel('Offer this game').check();
  await game.getByRole('button', { name: 'Save game' }).click();
  await saved(game);

  // The customer.
  await page.goto(`${playerOrigin}/smoke-cafe`);
  await heading('Play and win');
  await page.getByLabel('Mobile number (+91)').fill('9876543210');
  await page.getByLabel(/offers and voucher updates from Smoke Cafe/).check();
  await page.getByLabel(/18/).check();
  await page.getByRole('button', { name: 'Send code on WhatsApp' }).click();
  await heading('Enter your code');
  await page.getByLabel('Code', { exact: true }).fill((await sent(apiOrigin, 'whatsapp')).code);
  await heading('Ready to play?');

  const started = page.waitForResponse((response) => response.url().endsWith('/v1/play/sessions/start'));
  await page.getByRole('button', { name: 'Play Perfect Pour' }).click();
  const session = await (await started).json();
  const canvas = page.getByRole('button', { name: 'Hold to pour, let go at the line' });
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
  const code = await page.locator('.voucher-code').innerText();

  // The counter: a signed-out staff member opens a redeem link and must still have the code after signing in.
  // The test builds the link itself; the QR image and the camera are not read.
  await page.goto(dashboardOrigin);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await heading('Sign in to your cafe');
  await page.goto(redeemLink(dashboardOrigin, code));
  await page.getByLabel('Email').fill('owner@example.com');
  await page.getByLabel('Password', { exact: true }).fill('smoke-owner-password');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await heading('Redeem a voucher');
  assert.equal(await page.getByLabel('Voucher code').inputValue(), code);
  await page.getByRole('button', { name: 'Redeem', exact: true }).click();
  await page.getByRole('status').filter({ hasText: 'Hand over: Free chai' }).waitFor();

  // An offer goes through the local queue to the one player who agreed.
  await page.getByRole('link', { name: 'Offers' }).click();
  await page.getByRole('button', { name: 'Rainy day chai' }).click();
  await page.getByRole('button', { name: 'Check cost' }).click();
  await page.getByRole('button', { name: /^Send and pay/ }).click();
  await page.getByText('Your offer is on its way.').waitFor();
  const offers = page.getByRole('region', { name: 'Sent offers' });
  for (let tries = 0; tries < 20 && !(await offers.getByText('1 sent').isVisible()); tries += 1) {
    await page.waitForTimeout(1000);
    await page.getByRole('button', { name: 'Refresh' }).click();
  }
  await offers.getByText('1 sent').waitFor();
  const stop = await page.request.post(`${dashboardOrigin}/v1/webhooks/meta-whatsapp`, {
    headers: { 'x-hub-signature-256': 'mock' },
    data: { entry: [{ changes: [{ field: 'messages', value: { messages: [{ from: '919876543210', text: { body: 'STOP' } }] } }] }] },
  });
  assert.equal(stop.status(), 200, await stop.text());

  await page.getByRole('link', { name: 'Analytics' }).click();
  await page.getByRole('region', { name: 'Funnel' }).getByText('Rewards redeemed').waitFor();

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
  const { orderId } = await post('/billing/subscribe', { tier: 'BASE' });
  const paid = await page.request.post(`${dashboardOrigin}/v1/webhooks/razorpay`, {
    headers: { 'x-razorpay-signature': 'mock' },
    data: { type: 'order.paid', orderId },
  });
  assert.equal(paid.status(), 200, await paid.text());

  await page.goto(playerOrigin);
  await heading('Cafes to play at');
  await page.getByText('Win: Free chai').waitFor();
  assert.equal(await page.getByText('Show more cafes').isVisible(), false, 'one cafe has no next page');
  await page.getByLabel('Search by cafe name').fill('nothing like this');
  await page.getByText('No cafe matches yet.').waitFor();
  await page.getByLabel('Search by cafe name').fill('smoke');
  await page.getByLabel('City').selectOption({ label: 'Pune' });
  const shown = page.locator('img.cafe-photo');
  await shown.scrollIntoViewIfNeeded();
  await page.waitForFunction(() => document.querySelector('img.cafe-photo')?.naturalWidth > 0);
  await page.getByRole('link', { name: 'Play here' }).click();
  await heading('Ready to play?');

  await page.goto(`${playerOrigin}/second-cafe`);
  await heading('One thing first');
  await page.getByLabel(/18/).check();
  await page.getByRole('button', { name: 'Continue' }).click();
  await heading('Ready to play?');

  await page.goto(playerOrigin);
  await page.getByRole('button', { name: 'Log out' }).click();
  await page.getByRole('button', { name: 'Login' }).click();
  await heading('Choose your cafe');
  await page.getByRole('link', { name: 'Sign in here' }).click();
  await heading('Play and win');

  await privacyLoop({ page, apiOrigin, playerOrigin, dashboardOrigin });
}

/** The privacy page keeps working with the platform closed: the contact, a stop link and deletion. */
async function privacyLoop({ page, apiOrigin, playerOrigin, dashboardOrigin }) {
  const heading = (name) => page.getByRole('heading', { name, exact: true }).waitFor();

  await page.goto(`${dashboardOrigin}/admin/cafes`);
  const cafe = page.getByRole('listitem', { name: 'Second Cafe' });
  await cafe.getByRole('button', { name: 'Suspend' }).click();
  await cafe.getByRole('button', { name: 'Yes, suspend' }).click();
  await cafe.getByRole('button', { name: 'Activate' }).click();
  await cafe.getByRole('button', { name: 'Suspend' }).waitFor();

  await page.goto(`${dashboardOrigin}/admin/campaigns`);
  await page.getByText('Nothing is waiting.').waitFor();

  await page.goto(`${dashboardOrigin}/admin/compliance`);
  const limits = page.getByRole('region', { name: 'Login code limits' });
  await limits.getByRole('button', { name: 'Ignore limits' }).click();
  await limits.getByRole('button', { name: 'End now' }).click();
  await page.getByRole('region', { name: 'Admin actions' }).getByText('TENANT_SUSPENDED').waitFor();
  await page.getByRole('region', { name: 'Consent log' }).getByText('OPT_OUT').waitFor();

  await page.goto(`${dashboardOrigin}/admin`);
  await page.getByLabel(/^Grievance officer name/).fill('Asha Rao');
  await page.getByLabel('Grievance officer email').fill('grievance@example.com');
  await page.getByRole('button', { name: 'Save text' }).click();
  await page.getByRole('status').filter({ hasText: 'Saved.' }).waitFor();
  const closed = await page.request.patch(`${dashboardOrigin}/v1/admin/platform/config`, { data: { isPlatformLive: false } });
  assert.equal(closed.status(), 200, await closed.text());

  await page.goto(`${playerOrigin}/privacy#token=not-ours`);
  await page.getByRole('button', { name: 'Stop all messages' }).click();
  await page.getByRole('alert').filter({ hasText: 'This link is not valid' }).waitFor();

  await page.goto(playerOrigin);
  await page.getByRole('link', { name: 'Privacy' }).click();
  await heading('Grievance Officer');
  await page.getByText('Asha Rao').waitFor();
  await page.getByLabel('Mobile number (+91)').fill('9876543210');
  await page.getByRole('button', { name: 'Send code' }).click();
  await page.getByLabel(/^Code/).waitFor();
  await page.getByLabel(/^Code/).fill((await sent(apiOrigin, 'whatsapp')).code);
  await page.getByRole('button', { name: 'Delete my data' }).click();
  await page.getByRole('status').filter({ hasText: 'Your data is deleted.' }).waitFor();
}
