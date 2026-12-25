// A short walk through the running stack in a real browser: what a visitor sees while the platform is closed, then
// Super-Admin sign-in and the game catalog. The wider flows are QA-2 and QA-3.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

import { chromium } from 'playwright-core';

import { totpCode } from '../../apps/api/src/admin/totp.ts';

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
