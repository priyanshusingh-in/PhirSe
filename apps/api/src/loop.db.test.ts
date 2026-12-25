// The whole customer loop through the real routes. Needs Postgres: run with `pnpm test:db`.
import {
  CONSENT_VERSION,
  adminCampaignsResponseSchema,
  adminTenantsResponseSchema,
  analyticsSchema,
  complianceLogsResponseSchema,
  complianceSummarySchema,
  cupsFor,
  type AdminTenantsResponse,
  type BillingSummary,
  type CampaignsResponse,
  type DirectoryResponse,
  type RoundResult,
  type StartSessionResponse,
} from '@phirse/shared';
import { drizzle } from 'drizzle-orm/node-postgres';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { COOKIE_NAME } from './admin/auth';
import { createAdmin } from './admin/create-admin';
import { createSession } from './admin/sessions';
import { createApp } from './app';
import { cleanDrafts } from './campaigns/copy';
import type { CampaignMessage } from './campaigns/queue';
import { DEAD_LETTER_QUEUE, consumeCampaigns, sweepCampaigns } from './campaigns/send';
import { pgOpenDb } from './db/client';
import * as schema from './db/schema';
import { seed } from './db/seed';
import { createTestDatabase } from './db/test-db';
import { optOutToken } from './crypto';
import type { AppDeps, Env } from './env';
import { devOutbox } from './providers';
import { SendError } from './providers/types';
import { indiaDay } from './time';

let client: pg.Client;
let drop: () => Promise<void>;
let app: ReturnType<typeof createApp>;
let deps: AppDeps;
const queued: CampaignMessage[] = [];
const photos = new Map<string, { body: Uint8Array; httpMetadata: { contentType: string } }>();

const env = {
  DEV_MOCK_MODE: 'true',
  CAMPAIGN_QUEUE: {
    sendBatch: (messages: { body: CampaignMessage }[]) => {
      queued.push(...messages.map((m) => m.body));
      return Promise.resolve();
    },
  },
  META_VERIFY_TOKEN: 'verify-me',
  IMAGES: {
    put: (key: string, value: Uint8Array, options: { httpMetadata: { contentType: string } }) => {
      photos.set(key, { body: value, httpMetadata: options.httpMetadata });
      return Promise.resolve();
    },
    get: (key: string) => Promise.resolve(photos.get(key) ?? null),
    delete: (key: string) => Promise.resolve(void photos.delete(key)),
  },
  PASSWORD_PEPPER: 'p',
  PHONE_HMAC_PEPPER: 'h',
  OTP_PEPPER: 'o',
  STAFF_PIN_PEPPER: 's',
  DASHBOARD_ORIGIN: 'http://dash.test',
  ENCRYPTION_KEYS: '{"current":1,"keys":{"1":"sYQvmtnGce6fPQ2nN6wseForZYs9/H+bBWo/HQVbhb8="}}',
} as unknown as Env;

beforeAll(async () => {
  let url: string;
  ({ url, client, drop } = await createTestDatabase());
  deps = { openDb: () => pgOpenDb(url), hit: () => Promise.resolve({ allowed: true }) };
  app = createApp(deps);
  await seed(client, 'help@test.in');
  await client.query('update platform_config set is_platform_live = true');
  await createAdmin(drizzle(client, { schema }), 'p', { email: 'pricing@test.in', password: 'Correct-horse-battery-1' });
  await client.query(
    `insert into platform_pricing (base_plan_paise, pro_plan_paise, base_otp_quota, pro_otp_quota, otp_overage_paise,
       whatsapp_marketing_paise, configured_by_admin_id)
     select 99900, 199900, 500, 2000, 25, 90, id from admins limit 1`,
  );
});
afterAll(() => drop());

async function send(method: string, path: string, body?: unknown, cookie = '') {
  const response = await app.request(
    path,
    { method, headers: { cookie, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
    env,
  );
  return {
    status: response.status,
    body: await response.json<Record<string, unknown>>(),
    cookie: response.headers.get('set-cookie')?.split(';')[0] ?? '',
  };
}

const lastSent = (provider: 'whatsapp' | 'email') => devOutbox.list().filter((e) => e.provider === provider).at(-1)?.body ?? {};
const emailToken = () => String(lastSent('email').text).split('#token=')[1] ?? '';

async function newCafe(slug: string) {
  const made = await send('POST', '/v1/owner/auth/register', {
    cafeName: `Cafe ${slug}`,
    slug,
    email: `${slug}@test.in`,
    password: 'long-enough-password',
  });
  expect(made.status).toBe(201);
  // Paying is covered by the billing tests; here the plan is simply current.
  await client.query(`update tenants set plan_paid_until = current_date + 30 where slug = $1`, [slug]);
  return made.cookie;
}

async function signInPlayer(slug: string, phone: string) {
  await send('POST', '/v1/play/auth/send-otp', { slug, phone, turnstileToken: 'ok' });
  const verified = await send('POST', '/v1/play/auth/verify-otp', {
    slug,
    phone,
    code: lastSent('whatsapp').code,
    consent: { cafeMarketing: true, networkMarketing: false, ageConfirmed: true, textVersion: CONSENT_VERSION },
  });
  expect(verified.status).toBe(200);
  return verified.cookie;
}

/** Pours that stop close to each line: the hold time that gives the target level, give or take a few ms. */
function goodPours(seed: string) {
  let at = 0;
  return cupsFor(seed, { difficulty: 'normal' }).map((cup) => {
    // level after release = rate * (hold - 130 + 110) / 1000 for holds longer than the ramp
    const holdMs = Math.round((cup.target / cup.rate) * 1000 + 20) + 4;
    const pour = { startMs: at, holdMs };
    at += holdMs + 1000;
    return pour;
  });
}

async function playRound(player: string, slug: string, pours?: unknown) {
  const started = await send('POST', '/v1/play/sessions/start', { slug, gameId: 'perfect-pour' }, player);
  if (started.status !== 200) return started;
  const session = started.body as unknown as StartSessionResponse;
  // The server compares the pours with its own clock, so move the start back instead of waiting.
  await client.query(`update game_sessions set started_at = started_at - interval '60 seconds' where id = $1`, [session.sessionToken]);
  return send('POST', '/v1/play/sessions/complete', {
    sessionToken: session.sessionToken,
    telemetry: { pours: pours ?? goodPours(session.seed) },
  }, player);
}

describe('customer loop', () => {
  let owner = '';
  let other = '';
  let player = '';

  it('registers a cafe, refuses duplicates and confirms the email once', async () => {
    owner = await newCafe('chai-corner');
    const token = emailToken();
    const again = await send('POST', '/v1/owner/auth/register', {
      cafeName: 'Copy',
      slug: 'chai-corner',
      email: 'copy@test.in',
      password: 'long-enough-password',
    });
    expect(again.body.code).toBe('CONFLICT');
    expect((await send('POST', '/v1/owner/auth/verify-email', { token })).status).toBe(200);
    expect((await send('POST', '/v1/owner/auth/verify-email', { token })).body.code).toBe('LINK_INVALID');
    other = await newCafe('other-cafe');
  });

  it('signs in only with the right password and resets it by email', async () => {
    const login = (password: string) => send('POST', '/v1/owner/auth/login', { email: 'other-cafe@test.in', password });
    expect((await login('wrong')).body.code).toBe('INVALID_CREDENTIALS');
    await send('POST', '/v1/owner/auth/forgot-password', { email: 'other-cafe@test.in' });
    const older = emailToken();
    await send('POST', '/v1/owner/auth/forgot-password', { email: 'other-cafe@test.in' });
    const reset = await send('POST', '/v1/owner/auth/reset-password', { token: emailToken(), password: 'another-password' });
    expect(reset.status).toBe(200);
    // Once one link has been used, the others are dead.
    const stale = await send('POST', '/v1/owner/auth/reset-password', { token: older, password: 'third-password' });
    expect(stale.body.code).toBe('LINK_INVALID');
    // The reset ends the earlier session.
    expect((await send('GET', '/v1/owner/tenant', undefined, other)).status).toBe(401);
    other = (await login('another-password')).cookie;
    expect((await send('GET', '/v1/owner/tenant', undefined, other)).status).toBe(200);
  });

  it('needs a reward before a game is offered, and keeps the cafe closed until then', async () => {
    expect((await send('GET', '/v1/owner/tenant')).status).toBe(401);
    const early = await send('POST', '/v1/play/auth/send-otp', { slug: 'chai-corner', phone: '9000000001', turnstileToken: 'ok' });
    expect(early.body.code).toBe('CAFE_UNAVAILABLE');
    const noReward = await send('PATCH', '/v1/owner/games/perfect-pour', { isEnabled: true }, owner);
    expect(noReward.body.code).toBe('VALIDATION_ERROR');
    const set = await send('PATCH', '/v1/owner/games/perfect-pour', { isEnabled: true, rewardTitle: 'Free chai' }, owner);
    expect(set.body).toMatchObject({ isEnabled: true, dailyRedemptionLimit: 50, maxWinsPerPlayerPerDay: 1 });
    await send('PATCH', '/v1/owner/tenant', { staffPin: '4321' }, owner);
  });

  it('allows three tries per code and stores the consent', async () => {
    const phone = '9000000001';
    await send('POST', '/v1/play/auth/send-otp', { slug: 'chai-corner', phone, turnstileToken: 'ok' });
    const code = String(lastSent('whatsapp').code);
    const wrong = code === '0000' ? '0001' : '0000';
    const attempt = (value: string) =>
      send('POST', '/v1/play/auth/verify-otp', {
        slug: 'chai-corner',
        phone,
        code: value,
        consent: { cafeMarketing: false, networkMarketing: false, ageConfirmed: true, textVersion: CONSENT_VERSION },
      });
    for (let i = 0; i < 3; i += 1) expect((await attempt(wrong)).body.code).toBe('OTP_INVALID');
    expect((await attempt(code)).body.code).toBe('OTP_EXPIRED');
    const turnstile = await send('POST', '/v1/play/auth/send-otp', { slug: 'chai-corner', phone, turnstileToken: 'mock-fail' });
    expect(turnstile.body.code).toBe('TURNSTILE_FAILED');

    player = await signInPlayer('chai-corner', phone);
    const logs = await client.query(`select action, scope from consent_audit_logs`);
    expect(logs.rows).toHaveLength(1);
    const stored = await client.query<{ phone_encrypted_aes256: string }>(`select phone_encrypted_aes256 from players`);
    expect(stored.rows[0]?.phone_encrypted_aes256).not.toContain(phone);
    const page = await send('GET', '/v1/play/tenants/chai-corner', undefined, player);
    expect(page.body).toMatchObject({ visitor: 'READY', isOpen: true, voucher: null });
  });

  it('rejects impossible rounds and pays one win a day', async () => {
    const overlap = [1, 2, 3].map(() => ({ startMs: 0, holdMs: 1000 }));
    expect((await playRound(player, 'chai-corner', overlap)).body.code).toBe('SESSION_INVALID');

    const lost = await playRound(player, 'chai-corner', [0, 2000, 4000].map((startMs) => ({ startMs, holdMs: 1 })));
    expect(lost.body).toMatchObject({ outcome: 'LOSS', score: 0 });

    const won = (await playRound(player, 'chai-corner')).body as unknown as RoundResult;
    expect(won.outcome).toBe('WIN');
    expect((await playRound(player, 'chai-corner')).body.code).toBe('WIN_LIMIT_REACHED');
  });

  it('locks the PIN after three wrong tries, and the owner can still redeem by code', async () => {
    const page = await send('GET', '/v1/play/tenants/chai-corner', undefined, player);
    const voucher = page.body.voucher as { id: string; code: string };
    const pin = (value: string) => send('POST', `/v1/play/vouchers/${voucher.id}/redeem-pin`, { pin: value }, player);
    expect((await pin('0000')).body.code).toBe('PIN_INCORRECT');
    expect((await pin('0000')).body.code).toBe('PIN_INCORRECT');
    expect((await pin('0000')).body.code).toBe('PIN_LOCKED');
    expect((await pin('4321')).body.code).toBe('PIN_LOCKED');

    const stranger = await signInPlayer('chai-corner', '9000000002');
    expect((await send('GET', `/v1/play/vouchers/${voucher.id}/status`, undefined, stranger)).status).toBe(404);
    // Another cafe cannot redeem it.
    expect((await send('POST', '/v1/owner/vouchers/redeem-code', { code: voucher.code }, other)).status).toBe(404);

    const done = await send('POST', '/v1/owner/vouchers/redeem-code', { code: voucher.code.toLowerCase() }, owner);
    expect(done.body).toMatchObject({ rewardTitle: 'Free chai', today: { won: 1, redeemed: 1, dailyLimit: 50 } });
    const twice = await send('POST', '/v1/owner/vouchers/redeem-code', { code: voucher.code }, owner);
    expect(twice.body.code).toBe('VOUCHER_REDEEMED');
    expect((await send('GET', `/v1/play/vouchers/${voucher.id}/status`, undefined, player)).body.status).toBe('REDEEMED');
  });

  it('gives nothing for a round finished after the cafe was suspended', async () => {
    const late = await signInPlayer('chai-corner', '9000000005');
    const started = await send('POST', '/v1/play/sessions/start', { slug: 'chai-corner', gameId: 'perfect-pour' }, late);
    const { sessionToken, seed: cupSeed } = started.body as unknown as StartSessionResponse;
    await client.query(`update tenants set status = 'SUSPENDED' where slug = 'chai-corner'`);
    const done = await send('POST', '/v1/play/sessions/complete', { sessionToken, telemetry: { pours: goodPours(cupSeed) } }, late);
    expect(done.body.code).toBe('CAFE_UNAVAILABLE');
    await client.query(`update tenants set status = 'ACTIVE' where slug = 'chai-corner'`);
  });

  it('holds the daily cap when two players win at once', async () => {
    await send('PATCH', '/v1/owner/games/perfect-pour', { dailyRedemptionLimit: 2 }, owner);
    const players = [await signInPlayer('chai-corner', '9000000003'), await signInPlayer('chai-corner', '9000000004')];
    const results = await Promise.all(players.map((cookie) => playRound(cookie, 'chai-corner')));
    expect(results.map((r) => r.body.outcome).sort()).toEqual(['SOLD_OUT', 'WIN']);
    const count = await client.query<{ n: number }>('select count(*)::int as n from vouchers');
    expect(count.rows[0]?.n).toBe(2);
  });
});

describe('cafe directory', () => {
  const list = async (query = '') => (await send('GET', `/v1/play/cafes${query}`)).body as unknown as DirectoryResponse;
  let cityId = '';

  it('lets the Super-Admin keep a city list without two spellings of one city', async () => {
    const db = drizzle(client, { schema });
    const admin = await createAdmin(db, 'p', { email: 'admin@test.in', password: 'Correct-horse-battery-1' });
    const cookie = `${COOKIE_NAME}=${await createSession(db, admin.id, new Date())}`;
    expect((await send('POST', '/v1/admin/cities', { name: 'Pune' })).status).toBe(401);
    const made = await send('POST', '/v1/admin/cities', { name: 'Pune' }, cookie);
    expect(made.status).toBe(201);
    cityId = (made.body.cities as { id: string }[])[0]?.id ?? '';
    expect((await send('POST', '/v1/admin/cities', { name: 'pune' }, cookie)).body.code).toBe('CONFLICT');
    const renamed = await send('PATCH', `/v1/admin/cities/${cityId}`, { name: 'Pune City' }, cookie);
    expect(renamed.body.cities).toMatchObject([{ name: 'Pune City', isActive: true, cafes: 0 }]);
  });

  it('lists a cafe only with a confirmed email, a city, an address and the owner willing', async () => {
    const owner = (await send('POST', '/v1/owner/auth/login', { email: 'chai-corner@test.in', password: 'long-enough-password' })).cookie;
    expect((await list()).cafes).toEqual([]);
    expect((await send('PATCH', '/v1/owner/tenant', { cityId, address: '12 MG Road', area: 'Camp' }, owner)).status).toBe(200);
    const page = await list();
    expect(page.cafes).toMatchObject([{ slug: 'chai-corner', city: 'Pune City', rewardTitle: 'Free chai', isOpen: true }]);
    expect(page.cities).toMatchObject([{ id: cityId }]);
    expect((await list('?search=corner&city=' + cityId)).cafes).toHaveLength(1);
    // A percent sign is searched for as a letter.
    expect((await list('?search=%25')).cafes).toHaveLength(0);
    await send('PATCH', '/v1/owner/tenant', { isListed: false }, owner);
    expect((await list()).cafes).toEqual([]);
    await send('PATCH', '/v1/owner/tenant', { isListed: true }, owner);
    await client.query(`update tenants set email_verified_at = null where slug = 'chai-corner'`);
    expect((await list()).cafes).toEqual([]);
    await client.query(`update tenants set email_verified_at = now() where slug = 'chai-corner'`);
  });

  it('pages through the list without repeating or dropping a cafe', async () => {
    await client.query(
      `insert into tenants (slug, name, owner_email, password_hash, email_verified_at, city_id, address)
       select 'page-' || n, 'Page Cafe ' || lpad(n::text, 2, '0'), 'page-' || n || '@test.in', 'x', now(), $1, 'Road'
       from generate_series(1, 25) n`,
      [cityId],
    );
    const first = await list('?search=page%20cafe');
    const second = await list('?search=page%20cafe&page=2');
    expect([first.cafes.length, first.hasMore, second.cafes.length, second.hasMore]).toEqual([20, true, 5, false]);
    expect(new Set([...first.cafes, ...second.cafes].map((cafe) => cafe.slug)).size).toBe(25);
  });

  it('asks a signed-in player for consent at a new cafe, and logs out', async () => {
    const player = await signInPlayer('chai-corner', '9000000006');
    const second = await newCafe('second-cafe');
    await send('POST', '/v1/owner/auth/verify-email', { token: emailToken() });
    await send('PATCH', '/v1/owner/games/perfect-pour', { isEnabled: true, rewardTitle: 'Free bun' }, second);
    const page = () => send('GET', '/v1/play/tenants/second-cafe', undefined, player);
    expect((await page()).body.visitor).toBe('NEEDS_CONSENT');
    const early = await send('POST', '/v1/play/sessions/start', { slug: 'second-cafe', gameId: 'perfect-pour' }, player);
    expect(early.body.code).toBe('CONSENT_REQUIRED');
    const consent = { cafeMarketing: false, networkMarketing: false, ageConfirmed: true, textVersion: CONSENT_VERSION };
    expect((await send('POST', '/v1/play/tenants/second-cafe/consent', consent)).status).toBe(401);
    expect((await send('POST', '/v1/play/tenants/second-cafe/consent', consent, player)).status).toBe(200);
    expect((await page()).body.visitor).toBe('READY');
    expect((await send('GET', '/v1/play/auth/session', undefined, player)).body.signedIn).toBe(true);
    await send('POST', '/v1/play/auth/logout', undefined, player);
    // The old cookie is dead on the server, not only cleared in the browser.
    expect((await send('GET', '/v1/play/auth/session', undefined, player)).body.signedIn).toBe(false);
    expect((await page()).body.visitor).toBe('SIGNED_OUT');
  });
});

describe('privacy page', () => {
  const erasePhone = '9000000007';
  const request = (phone: string) => send('POST', '/v1/privacy/erase/request', { phone, turnstileToken: 'ok' });
  const confirm = (phone: string, code: string) => send('POST', '/v1/privacy/erase/confirm', { phone, code });
  const playerCount = async (where: string) =>
    (await client.query<{ n: number }>(`select count(*)::int as n from players where ${where}`)).rows[0]?.n;

  it('stops offers from a signed link, once, and refuses a forged one', async () => {
    await signInPlayer('chai-corner', erasePhone);
    const { rows } = await client.query<{ id: string }>('select id from players order by created_at desc limit 1');
    const id = rows[0]?.id ?? '';
    const forged = await send('POST', '/v1/privacy/opt-out', { token: await optOutToken('wrong', id) });
    expect(forged.body.code).toBe('LINK_INVALID');
    const token = await optOutToken('h', id);
    expect((await send('POST', '/v1/privacy/opt-out', { token })).status).toBe(200);
    expect((await send('POST', '/v1/privacy/opt-out', { token })).status).toBe(200);
    expect(await playerCount(`global_opt_out and id = '${id}'`)).toBe(1);
    const logs = await client.query(`select 1 from consent_audit_logs where player_id = $1 and action = 'OPT_OUT'`, [id]);
    expect(logs.rows).toHaveLength(1);
  });

  it('erases a number by a code no cafe pays for, even while the platform is closed', async () => {
    const player = await signInPlayer('chai-corner', erasePhone);
    const billed = async () =>
      (await client.query<{ n: number }>('select coalesce(sum(otps_sent), 0)::int as n from otp_usage_monthly')).rows[0]?.n;
    const before = await billed();
    const codes = async () =>
      (await client.query<{ n: number }>('select count(*)::int as n from otp_verifications')).rows[0]?.n;
    const codesBefore = (await codes()) ?? 0;
    await client.query('update platform_config set is_platform_live = false');
    expect((await request(erasePhone)).status).toBe(200);
    expect(await billed()).toBe(before);
    const code = String(lastSent('whatsapp').code);
    const wrong = code === '0000' ? '0001' : '0000';
    expect((await confirm(erasePhone, wrong)).body.code).toBe('OTP_INVALID');
    expect((await confirm(erasePhone, code)).status).toBe(200);
    expect((await confirm(erasePhone, code)).body.code).toBe('OTP_EXPIRED');
    // Erasing must not lower the count that the daily breakers read: only the new code was added.
    expect(await codes()).toBe(codesBefore + 1);
    expect(await playerCount(`erased_at is not null and phone_encrypted_aes256 is null and phone_hmac like 'erased:%'`)).toBe(1);
    const erasures = await client.query(`select scope from consent_audit_logs where action = 'ERASURE'`);
    expect(erasures.rows).toEqual([{ scope: 'ALL' }]);
    expect((await send('GET', '/v1/privacy/contact')).body).toMatchObject({ supportEmail: 'help@test.in', grievanceOfficer: null });
    await client.query('update platform_config set is_platform_live = true');
    expect((await send('GET', '/v1/play/auth/session', undefined, player)).body.signedIn).toBe(false);
    // The number signs up again as somebody new.
    const before2 = await playerCount('true');
    await signInPlayer('chai-corner', erasePhone);
    expect(await playerCount('true')).toBe((before2 ?? 0) + 1);
  });

  it('answers the same for a number it has never seen', async () => {
    expect((await request('9000000099')).status).toBe(200);
    expect((await confirm('9000000099', String(lastSent('whatsapp').code))).status).toBe(200);
  });
});

describe('billing', () => {
  let owner = '';

  const webhook = async (orderId: unknown, signature = 'mock') => {
    const response = await app.request(
      '/v1/webhooks/razorpay',
      { method: 'POST', headers: { 'x-razorpay-signature': signature }, body: JSON.stringify({ type: 'order.paid', orderId }) },
      env,
    );
    return response.status;
  };
  const buy = async (path: 'topup' | 'subscribe', body: unknown) => {
    const order = await send('POST', `/v1/owner/billing/${path}`, body, owner);
    expect(order.body.checkout).toBe('mock');
    return order.body.orderId;
  };
  const summary = async () => (await send('GET', '/v1/owner/billing', undefined, owner)).body as unknown as BillingSummary;
  const askCode = (phone: string) => send('POST', '/v1/play/auth/send-otp', { slug: 'money-cafe', phone, turnstileToken: 'ok' });
  const paidUntil = (days: number) =>
    client.query(`update tenants set plan_paid_until = $1 where slug = 'money-cafe'`, [
      indiaDay(new Date(Date.now() + days * 86_400_000)),
    ]);
  const monthFrom = async (date: string) =>
    (await client.query<{ d: string }>(`select ($1::date + interval '1 month')::date::text as d`, [date])).rows[0]?.d;
  const isOpen = async () => (await send('GET', '/v1/play/tenants/money-cafe')).body.isOpen;

  it('keeps an unpaid cafe closed until the signed webhook pays it, once', async () => {
    owner = await newCafe('money-cafe');
    await send('POST', '/v1/owner/auth/verify-email', { token: emailToken() });
    await send('PATCH', '/v1/owner/games/perfect-pour', { isEnabled: true, rewardTitle: 'Free chai' }, owner);
    await client.query(`update tenants set plan_paid_until = null where slug = 'money-cafe'`);
    expect(await isOpen()).toBe(false);
    expect((await askCode('9000000001')).body.code).toBe('CAFE_UNAVAILABLE');

    const order = await buy('subscribe', { tier: 'BASE' });
    expect((await summary()).plan.state).toBe('UNPAID');
    expect(await webhook(order, 'forged')).toBe(401);
    expect(await webhook('order_unknown')).toBe(200);
    expect(await Promise.all([webhook(order), webhook(order), webhook(order)])).toEqual([200, 200, 200]);
    expect((await summary()).plan).toMatchObject({ state: 'PAID', paidUntil: await monthFrom(indiaDay(new Date())) });
    expect(await isOpen()).toBe(true);
  });

  it('adds months to the same plan but starts a different plan today', async () => {
    const first = (await summary()).plan.paidUntil ?? '';
    await webhook(await buy('subscribe', { tier: 'BASE' }));
    expect((await summary()).plan.paidUntil).toBe(await monthFrom(first));
    await webhook(await buy('subscribe', { tier: 'PRO' }));
    expect((await summary()).plan).toMatchObject({ tier: 'PRO', paidUntil: await monthFrom(indiaDay(new Date())) });
    await webhook(await buy('subscribe', { tier: 'BASE' }));
  });

  it('credits a top-up once and refuses amounts out of range', async () => {
    expect((await send('POST', '/v1/owner/billing/topup', { amountPaise: 9_900 }, owner)).status).toBe(400);
    const order = await buy('topup', { amountPaise: 10_000 });
    await Promise.all([webhook(order), webhook(order)]);
    const after = await summary();
    expect(after.walletBalancePaise).toBe(10_000);
    expect(after.ledger).toMatchObject([{ entryType: 'CREDIT_TOPUP', amountPaise: 10_000, balanceAfterPaise: 10_000 }]);
  });

  it('charges the wallet past the quota, never below zero, and gives back a code that was not sent', async () => {
    await client.query(
      `insert into otp_usage_monthly (tenant_id, year_month, otps_sent)
       select id, $1, 500 from tenants where slug = 'money-cafe'`,
      [indiaDay(new Date()).slice(0, 7)],
    );
    await client.query(`update tenants set wallet_balance_paise = 50 where slug = 'money-cafe'`);

    vi.spyOn(devOutbox, 'add').mockImplementationOnce(() => {
      throw new Error('no network');
    });
    expect((await askCode('9000000002')).body.code).toBe('MESSAGE_NOT_SENT');
    expect(await summary()).toMatchObject({ walletBalancePaise: 50, otp: { used: 500, overageChargedPaise: 0 } });

    const phones = ['9000000003', '9000000004', '9000000005', '9000000006'];
    const answers = await Promise.all(phones.map(askCode));
    expect(answers.filter((a) => a.status === 200)).toHaveLength(2);
    expect(answers.filter((a) => a.body.code === 'OTP_QUOTA_EXHAUSTED')).toHaveLength(2);
    expect(await summary()).toMatchObject({ walletBalancePaise: 0, otp: { used: 502, overageChargedPaise: 50 } });
    await client.query('delete from otp_usage_monthly');
  });

  it('serves through the seven grace days, then stops new rounds but not one already started', async () => {
    const player = await signInPlayer('money-cafe', '9000000007');
    await paidUntil(-7);
    expect(await isOpen()).toBe(true);
    const started = await send('POST', '/v1/play/sessions/start', { slug: 'money-cafe', gameId: 'perfect-pour' }, player);
    const session = started.body as unknown as StartSessionResponse;
    await client.query(`update game_sessions set started_at = started_at - interval '60 seconds' where id = $1`, [session.sessionToken]);
    await paidUntil(-8);
    expect((await summary()).plan.state).toBe('LAPSED');
    expect(await isOpen()).toBe(false);
    expect((await playRound(player, 'money-cafe')).body.code).toBe('CAFE_UNAVAILABLE');
    const done = await send(
      'POST',
      '/v1/play/sessions/complete',
      { sessionToken: session.sessionToken, telemetry: { pours: goodPours(session.seed) } },
      player,
    );
    const { voucher } = done.body as { voucher?: { code: string } };
    expect(voucher?.code).toBeDefined();
    expect((await send('GET', '/v1/play/tenants/money-cafe', undefined, player)).body.voucher).not.toBeNull();
    expect((await send('POST', '/v1/owner/vouchers/redeem-code', { code: voucher?.code }, owner)).status).toBe(200);
  });
});

describe('Super-Admin oversight', () => {
  let admin = '';

  beforeAll(async () => {
    const made = await createAdmin(drizzle(client, { schema }), 'p', { email: 'oversight@test.in', password: 'Correct-horse-battery-1' });
    admin = `${COOKIE_NAME}=${await createSession(drizzle(client, { schema }), made.id, new Date())}`;
  });

  it('lists cafes without customer data and suspends and restores one', async () => {
    expect((await send('GET', '/v1/admin/tenants')).status).toBe(401);
    const list = await send('GET', '/v1/admin/tenants?search=MONEY', undefined, admin);
    const [cafe] = list.body.tenants as AdminTenantsResponse['tenants'];
    expect(cafe).toMatchObject({ slug: 'money-cafe', status: 'ACTIVE', planTier: 'BASE' });
    expect(adminTenantsResponseSchema.strict().safeParse(list.body).success).toBe(true);

    const patch = (status: string) => send('PATCH', `/v1/admin/tenants/${cafe?.id ?? ''}`, { status }, admin);
    await client.query(`update tenants set plan_paid_until = current_date + 30 where slug = 'money-cafe'`);
    expect((await patch('SUSPENDED')).body.status).toBe('SUSPENDED');
    expect((await send('GET', '/v1/play/tenants/money-cafe')).body.isOpen).toBe(false);
    expect((await patch('ACTIVE')).body.status).toBe('ACTIVE');
    expect((await send('GET', '/v1/play/tenants/money-cafe')).body.isOpen).toBe(true);
  });

  it('shows the audit logs and lets the code limits be raised for a few hours', async () => {
    const logs = async (kind: string) =>
      complianceLogsResponseSchema.parse((await send('GET', `/v1/admin/compliance/logs?kind=${kind}`, undefined, admin)).body);
    const consent = await logs('consent');
    expect(consent.logs.length).toBeGreaterThan(0);
    expect(JSON.stringify(consent)).not.toContain('9000000007');
    expect((await logs('admin')).logs.map((row) => ('action' in row ? row.action : ''))).toContain('TENANT_SUSPENDED');

    const breaker = await send('PATCH', '/v1/admin/compliance/otp-breaker', { dailyLimitGlobal: 5000, overrideHours: 2 }, admin);
    expect(breaker.body).toMatchObject({ dailyLimitGlobal: 5000 });
    expect(breaker.body.overrideUntil).not.toBeNull();
    const ended = await send('PATCH', '/v1/admin/compliance/otp-breaker', { overrideHours: 0 }, admin);
    expect(ended.body.overrideUntil).toBeNull();
    const summary = complianceSummarySchema.parse((await send('GET', '/v1/admin/compliance/summary', undefined, admin)).body);
    expect(summary.erased).toBeGreaterThan(0);
  });
});

describe('analytics', () => {
  it('counts one cafe only, and reaches only players who agreed and are outside both pauses', async () => {
    const owner = await newCafe('count-cafe');
    await send('POST', '/v1/owner/auth/verify-email', { token: emailToken() });
    await send('PATCH', '/v1/owner/games/perfect-pour', { isEnabled: true, rewardTitle: 'Free chai' }, owner);
    await send('GET', '/v1/play/tenants/count-cafe');
    const player = await signInPlayer('count-cafe', '9000000020');
    await playRound(player, 'count-cafe');

    const counts = async () =>
      analyticsSchema.parse((await send('GET', '/v1/owner/analytics?days=1', undefined, owner)).body);
    expect(await counts()).toEqual({
      days: 1,
      funnel: { scans: 1, otpSent: 1, verified: 1, played: 1, wins: 1, redeemed: 0 },
      audience: { all: 1, winners: 1, nonWinners: 0, eligibleNow: 1 },
    });
    await client.query(
      `update tenant_players set last_blasted_by_tenant_at = now() - interval '13 days'
       where tenant_id = (select id from tenants where slug = 'count-cafe')`,
    );
    expect((await counts()).audience).toMatchObject({ all: 1, eligibleNow: 0 });
    expect((await send('GET', '/v1/owner/analytics?days=2', undefined, owner)).status).toBe(400);
  });
});

describe('campaigns', () => {
  let owner = '';
  const phones = ['9100000001', '9100000002', '9100000003'];
  const text = 'Rain outside, chai inside. Free biscuit today.';

  /** Deliver what is on the queue, as Cloudflare would, and say how many groups asked for another try. */
  async function consume(queue = 'phirse-campaigns') {
    let retries = 0;
    const messages = queued.splice(0).map((body) => ({
      body,
      attempts: 1,
      ack: () => undefined,
      retry: () => {
        retries += 1;
        queued.push(body);
      },
    }));
    await consumeCampaigns(deps, env, { queue, messages } as unknown as MessageBatch<CampaignMessage>);
    return retries;
  }
  const rest = () =>
    client.query(`update players set last_blasted_at = null, last_network_blast_at = null;
                  update tenant_players set last_blasted_by_tenant_at = null`);
  const create = (requestId: string = crypto.randomUUID(), maxCostPaise = 10_000, scope = 'CAFE_ONLY') =>
    send('POST', '/v1/owner/campaigns', { scope, segment: 'ALL', language: 'en', message: text, maxCostPaise, requestId }, owner);
  const wallet = async () =>
    (await client.query<{ w: number }>(`select wallet_balance_paise as w from tenants where slug = 'offer-cafe'`)).rows[0]?.w;
  const list = async () => (await send('GET', '/v1/owner/campaigns', undefined, owner)).body as unknown as CampaignsResponse;
  const latest = async () => (await list()).campaigns[0];
  const sentTo = () => devOutbox.list().filter((e) => e.provider === 'whatsapp' && e.body.kind === 'template');
  const meta = async (value: unknown, signature = 'mock') =>
    (
      await app.request(
        '/v1/webhooks/meta-whatsapp',
        {
          method: 'POST',
          headers: { 'x-hub-signature-256': signature },
          body: JSON.stringify({ entry: [{ changes: [{ field: 'messages', value }] }] }),
        },
        env,
      )
    ).status;

  beforeAll(async () => {
    owner = await newCafe('offer-cafe');
    await send('POST', '/v1/owner/auth/verify-email', { token: emailToken() });
    await send('PATCH', '/v1/owner/games/perfect-pour', { isEnabled: true, rewardTitle: 'Free chai' }, owner);
    for (const phone of phones) await signInPlayer('offer-cafe', phone);
    await client.query(`update tenants set wallet_balance_paise = 2000 where slug = 'offer-cafe'`);
    await rest();
  });

  it('holds the cost once and sends to each player once, retrying when Meta asks', async () => {
    const estimate = await send('POST', '/v1/owner/campaigns/estimate', { scope: 'CAFE_ONLY', segment: 'ALL' }, owner);
    expect(estimate.body).toMatchObject({ recipientCount: 3, unitPricePaise: 90, totalCostPaise: 270 });
    expect((await create(undefined, 269)).body.code).toBe('CONFLICT');
    const requestId = crypto.randomUUID();
    const [first, second] = await Promise.all([create(requestId), create(requestId)]);
    expect(first.body.id).toBe(second.body.id);
    expect(await wallet()).toBe(1730);

    vi.spyOn(devOutbox, 'add').mockImplementationOnce(() => {
      throw new SendError(true);
    });
    expect(await consume()).toBe(1);
    expect(await consume()).toBe(0);
    expect(sentTo()).toHaveLength(3);
    expect(await latest()).toMatchObject({ status: 'COMPLETED', progress: { sent: 3, skipped: 0 } });
    expect((await create()).body.code).toBe('NO_AUDIENCE');
  });

  it('records delivery once and refunds a failed message once', async () => {
    const ids = (
      await client.query<{ id: string }>(`select meta_message_id as id from campaign_recipients where status = 'SENT'`)
    ).rows.map((row) => row.id);
    expect(await meta({}, 'forged')).toBe(401);
    await meta({ statuses: [{ id: ids[0], status: 'delivered' }] });
    await meta({ statuses: [{ id: ids[1], status: 'failed', errors: [{ code: 131_026 }] }] });
    await meta({ statuses: [{ id: ids[1], status: 'failed' }] });
    await meta({ statuses: [{ id: ids[0], status: 'failed' }] });
    expect(await latest()).toMatchObject({ progress: { sent: 1, delivered: 1, failed: 1 } });
    expect(await wallet()).toBe(1820);
  });

  it('honours STOP sent after the campaign was made', async () => {
    await rest();
    await create();
    expect(await meta({ messages: [{ from: `91${phones[0] ?? ''}`, type: 'text', text: { body: ' Stop Promotions ' } }] })).toBe(200);
    await consume();
    expect(await latest()).toMatchObject({ recipientCount: 3, progress: { sent: 2, skipped: 1 } });
    expect(await wallet()).toBe(1820 - 180);
  });

  it('reaches a player once when two campaigns race for them', async () => {
    await rest();
    const before = sentTo().length;
    await create();
    await create();
    const groups = queued.splice(0);
    await Promise.all(
      groups.map(async (group) => {
        await consumeCampaigns(deps, env, {
          queue: 'phirse-campaigns',
          messages: [{ body: group, attempts: 1, ack: () => undefined, retry: () => undefined }],
        } as unknown as MessageBatch<CampaignMessage>);
      }),
    );
    expect(sentTo().length - before).toBe(2);
    expect(await wallet()).toBe(1640 - 180);
  });

  it('refunds what was interrupted or given up, and queues again what was never queued', async () => {
    await rest();
    await create();
    const [group] = queued.splice(0);
    const [first] = group?.recipientIds ?? [];
    await client.query(`update campaign_recipients set claimed_at = now() - interval '11 minutes' where id = $1`, [first]);
    await client.query(`update campaign_recipients set updated_at = now() - interval '2 hours' where id <> $1 and status = 'QUEUED'`, [first]);
    await sweepCampaigns(deps, env);
    expect(queued.flatMap((m) => m.recipientIds)).toHaveLength(1);
    expect(await wallet()).toBe(1460 - 180 + 90);
    await consume(DEAD_LETTER_QUEUE);
    expect(await wallet()).toBe(1460);
    expect(await latest()).toMatchObject({ status: 'COMPLETED', progress: { failed: 2 } });
  });

  it('needs Pro for a network offer, counts a player once and waits for approval', async () => {
    await rest();
    expect((await create(undefined, 10_000, 'NETWORK_ALL')).body.code).toBe('PRO_PLAN_REQUIRED');
    await client.query(`update tenants set plan_tier = 'PRO' where slug = 'offer-cafe'`);
    await client.query(
      `insert into tenant_players (tenant_id, player_id, consent_network_marketing)
       select t.id, tp.player_id, true from tenant_players tp, tenants t
       where t.slug = 'money-cafe' and tp.tenant_id = (select id from tenants where slug = 'offer-cafe')
       on conflict do nothing`,
    );
    await client.query(`update tenant_players set consent_network_marketing = true
                        where tenant_id = (select id from tenants where slug = 'offer-cafe')`);
    const estimate = await send('POST', '/v1/owner/campaigns/estimate', { scope: 'NETWORK_ALL', segment: 'ALL' }, owner);
    // Three players, each with two rows; one of them said STOP.
    expect(estimate.body.recipientCount).toBe(2);
    expect((await create(undefined, 10_000, 'NETWORK_ALL')).status).toBe(201);
    expect(queued).toHaveLength(0);
    expect(await latest()).toMatchObject({ status: 'PENDING_APPROVAL' });
    expect(await wallet()).toBe(1280);
  });

  it('keeps the copy helper off until Super-Admin switches it on, and refuses unsafe drafts', async () => {
    const ask = () => send('POST', '/v1/owner/campaigns/improve-copy', { draft: 'free biscuit with chai', language: 'en' }, owner);
    expect((await list()).canImproveCopy).toBe(false);
    expect((await ask()).body.code).toBe('AI_UNAVAILABLE');
    await client.query('update platform_config set sarvam_enabled = true');
    expect((await list()).canImproveCopy).toBe(true);
    expect((await ask()).body.drafts).toHaveLength(3);

    const drafts = (first: string) => ({
      drafts: ['Warm Local', 'Direct Offer', 'Hinglish Friendly'].map((style, i) => ({
        style,
        text: i === 0 ? first : 'Chai and biscuit this evening.',
      })),
    });
    expect(cleanDrafts(drafts('<b>Visit</b> https://evil.example today for chai')).drafts[0]?.text).toBe('Visit today for chai');
    expect(() => cleanDrafts(drafts('Guaranteed lottery with every cup'))).toThrow(/copy helper/);
  });

  it('stops offers from the WhatsApp preference and never stores a number with a notice', async () => {
    const hook = (field: string, value: unknown) =>
      app.request(
        '/v1/webhooks/meta-whatsapp',
        { method: 'POST', headers: { 'x-hub-signature-256': 'mock' }, body: JSON.stringify({ entry: [{ changes: [{ field, value }] }] }) },
        env,
      );
    const optedOut = async () =>
      (await client.query<{ n: string }>('select count(*) as n from players where global_opt_out')).rows[0]?.n;
    const before = Number(await optedOut());
    await hook('user_preferences', {
      user_preferences: [{ wa_id: `91${phones[1] ?? ''}`, category: 'marketing_messages', value: 'stop' }],
    });
    expect(Number(await optedOut())).toBe(before + 1);
    await hook('message_template_status_update', { event: 'REJECTED', message_template_name: 'phirse_cafe_offer_en' });
    await hook('something_new', { wa_id: `91${phones[2] ?? ''}` });
    const alerts = (await client.query<{ field: string; event: string; detail: string }>('select field, event, detail from meta_alerts')).rows;
    expect(alerts).toEqual([{ field: 'message_template_status_update', event: 'REJECTED', detail: 'phirse_cafe_offer_en' }]);
    // Undone, so that the next test's network offer still has its two players.
    await client.query('update players set global_opt_out = false where phone_hmac = (select phone_hmac from players where global_opt_out order by created_at desc limit 1)');
  });

  it('answers the address check only with the right string', async () => {
    const check = (token: string) =>
      app.request(`/v1/webhooks/meta-whatsapp?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=42`, {}, env);
    expect(await (await check('verify-me')).text()).toBe('42');
    expect((await check('wrong')).status).toBe(401);
  });
});

describe('campaign approval', () => {
  it('sends an approved network offer once and returns the money for a rejected one', async () => {
    const made = await createAdmin(drizzle(client, { schema }), 'p', { email: 'moderator@test.in', password: 'Correct-horse-battery-1' });
    const admin = `${COOKIE_NAME}=${await createSession(drizzle(client, { schema }), made.id, new Date())}`;
    const queue = async () =>
      adminCampaignsResponseSchema.parse((await send('GET', '/v1/admin/campaigns', undefined, admin)).body);
    const review = (id: string, decision: string) =>
      send('POST', `/v1/admin/campaigns/${id}/review`, { decision }, admin);
    const wallet = async () =>
      (await client.query<{ w: number }>(`select wallet_balance_paise as w from tenants where slug = 'offer-cafe'`)).rows[0]?.w ?? 0;

    queued.length = 0;
    // A rename after asking must not change what the Super-Admin reads: the old name is what would be sent.
    await client.query(`update tenants set name = 'Renamed' where slug = 'offer-cafe'`);
    const [waiting] = (await queue()).pending;
    expect(waiting).toMatchObject({ cafeSlug: 'offer-cafe', recipientCount: 2 });
    expect(waiting?.preview).toContain('Hello from Cafe offer-cafe!');
    const before = await wallet();
    expect((await review(waiting?.id ?? '', 'REJECT')).status).toBe(200);
    expect(await wallet()).toBe(before + 180);
    expect((await review(waiting?.id ?? '', 'APPROVE')).body.code).toBe('CONFLICT');
    expect(queued).toHaveLength(0);

    await client.query('update players set last_blasted_at = null, last_network_blast_at = null');
    await client.query('update tenant_players set last_blasted_by_tenant_at = null');
    const owner = await send('POST', '/v1/owner/auth/login', { email: 'offer-cafe@test.in', password: 'long-enough-password' });
    const message = 'आज चाय के साथ बिस्कुट मुफ़्त';
    await send(
      'POST',
      '/v1/owner/campaigns',
      { scope: 'NETWORK_ALL', segment: 'ALL', language: 'hi', message, maxCostPaise: 1000, requestId: crypto.randomUUID() },
      owner.cookie,
    );
    const [next] = (await queue()).pending;
    const both = await Promise.all([review(next?.id ?? '', 'APPROVE'), review(next?.id ?? '', 'APPROVE')]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(queued.flatMap((m) => m.recipientIds)).toHaveLength(2);
    expect((await queue()).recent.map((c) => c.status)).toEqual(['QUEUED', 'REJECTED']);
  });
});

describe('cafe photos', () => {
  it('stores a real image, serves it, replaces the old one and refuses anything else', async () => {
    const owner = await newCafe('photo-cafe');
    const upload = (body: BodyInit, type: string) =>
      app.request('/v1/owner/tenant/image', { method: 'PUT', headers: { cookie: owner, 'content-type': type }, body }, env);
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);

    expect((await upload('<svg/>', 'image/jpeg')).status).toBe(400);
    expect((await upload(new Uint8Array(300 * 1024 + 1), 'image/jpeg')).status).toBe(400);
    // A stream has no Content-Length: it is still cut off, not read whole.
    let pulled = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulled += 1;
        controller.enqueue(new Uint8Array(64 * 1024));
      },
    });
    const streamed = await app.request(
      '/v1/owner/tenant/image',
      { method: 'PUT', headers: { cookie: owner, 'content-type': 'image/jpeg' }, body: endless, duplex: 'half' } as RequestInit,
      env,
    );
    expect(streamed.status).toBe(400);
    expect(pulled).toBeLessThan(20);
    const first = await (await upload(jpeg, 'image/png')).json<{ imagePath: string }>();
    const served = await app.request(first.imagePath, {}, env);
    // The type comes from the bytes, not from what the upload claimed.
    expect(served.headers.get('content-type')).toBe('image/jpeg');
    expect(served.headers.get('x-content-type-options')).toBe('nosniff');
    expect(new Uint8Array(await served.arrayBuffer())).toEqual(jpeg);

    const second = await (await upload(jpeg, 'image/jpeg')).json<{ imagePath: string }>();
    expect(second.imagePath).not.toBe(first.imagePath);
    expect(photos.size).toBe(1);
    expect((await app.request(first.imagePath, {}, env)).status).toBe(404);
    expect((await send('GET', '/v1/play/tenants/photo-cafe')).body.imagePath).toBe(second.imagePath);
  });
});

describe('security and state overlaps', () => {
  let owner = '';
  let player = '';
  const phone = '9200000001';
  const askCode = (number: string) =>
    send('POST', '/v1/play/auth/send-otp', { slug: 'safe-cafe', phone: number, turnstileToken: 'ok' });
  const verify = (number: string, code: unknown) =>
    send('POST', '/v1/play/auth/verify-otp', {
      slug: 'safe-cafe',
      phone: number,
      code,
      consent: { cafeMarketing: true, networkMarketing: false, ageConfirmed: true, textVersion: CONSENT_VERSION },
    });
  const target = { scope: 'CAFE_ONLY', segment: 'ALL' };
  const reach = async () => (await send('POST', '/v1/owner/campaigns/estimate', target, owner)).body.recipientCount;
  const voucherCount = async () =>
    Number(
      (await client.query<{ n: string }>(`select count(*) as n from vouchers v join tenants t on t.id = v.tenant_id where t.slug = 'safe-cafe'`))
        .rows[0]?.n,
    );

  beforeAll(async () => {
    owner = await newCafe('safe-cafe');
    await send('POST', '/v1/owner/auth/verify-email', { token: emailToken() });
    await send('PATCH', '/v1/owner/games/perfect-pour', { isEnabled: true, rewardTitle: 'Free chai' }, owner);
    await send('PATCH', '/v1/owner/tenant', { staffPin: '2468' }, owner);
    player = await signInPlayer('safe-cafe', phone);
  });

  it('kills an older code when a new one is asked for, and refuses an expired one', async () => {
    const number = '9200000002';
    await askCode(number);
    const first = String(lastSent('whatsapp').code);
    await askCode(number);
    const second = String(lastSent('whatsapp').code);
    expect(second).toMatch(/^\d{4}$/);
    if (first !== second) expect((await verify(number, first)).body.code).toBe('OTP_INVALID');
    await client.query(`update otp_verifications set expires_at = '2000-01-01' where verified_at is null`);
    expect((await verify(number, second)).body.code).toBe('OTP_EXPIRED');
  });

  it('never reopens a rejected round and never pays a replayed one twice', async () => {
    const start = async () =>
      (await send('POST', '/v1/play/sessions/start', { slug: 'safe-cafe', gameId: 'perfect-pour' }, player))
        .body as unknown as StartSessionResponse;
    const back = (id: string) =>
      client.query(`update game_sessions set started_at = started_at - interval '60 seconds' where id = $1`, [id]);
    const finish = (id: string, pours: unknown) =>
      send('POST', '/v1/play/sessions/complete', { sessionToken: id, telemetry: { pours } }, player);

    const cheated = await start();
    // Finished the instant it began: the pours cannot have happened.
    expect((await finish(cheated.sessionToken, goodPours(cheated.seed))).body.code).toBe('SESSION_INVALID');
    await back(cheated.sessionToken);
    expect((await finish(cheated.sessionToken, goodPours(cheated.seed))).body.code).toBe('SESSION_INVALID');

    const honest = await start();
    await back(honest.sessionToken);
    const both = await Promise.all([
      finish(honest.sessionToken, goodPours(honest.seed)),
      finish(honest.sessionToken, goodPours(honest.seed)),
    ]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect((await finish(honest.sessionToken, goodPours(honest.seed))).status).toBe(200);
    expect(await voucherCount()).toBe(1);
  });

  it('keeps an expired voucher expired', async () => {
    const voucher = (await send('GET', '/v1/play/tenants/safe-cafe', undefined, player)).body.voucher as {
      id: string;
      code: string;
    };
    await client.query(`update vouchers set expires_at = '2000-01-01' where id = $1`, [voucher.id]);
    expect((await send('POST', '/v1/owner/vouchers/redeem-code', { code: voucher.code }, owner)).body.code).toBe('VOUCHER_EXPIRED');
    const byPin = await send('POST', `/v1/play/vouchers/${voucher.id}/redeem-pin`, { pin: '2468' }, player);
    expect(byPin.body.code).toBe('VOUCHER_EXPIRED');
    expect((await send('GET', `/v1/play/vouchers/${voucher.id}/status`, undefined, player)).body.status).toBe('EXPIRED');
  });

  it('pauses offers for 7 days after any offer and 14 after one from the same cafe', async () => {
    const after = async (anyDays: number | null, sameDays: number | null) => {
      const at = (days: number | null) => (days === null ? null : new Date(Date.now() - days * 86_400_000 + 60_000));
      await client.query('update players set last_blasted_at = $1', [at(anyDays)]);
      await client.query('update tenant_players set last_blasted_by_tenant_at = $1', [at(sameDays)]);
      return reach();
    };
    expect(await after(null, null)).toBe(1);
    expect(await after(7, null)).toBe(0);
    expect(await after(8, null)).toBe(1);
    expect(await after(8, 14)).toBe(0);
    expect(await after(8, 15)).toBe(1);
  });

  it('shows neither Partner nor Super-Admin a phone number, its hash or its ciphertext', async () => {
    await client.query('update players set last_blasted_at = null');
    await client.query('update tenant_players set last_blasted_by_tenant_at = null');
    await client.query(`update tenants set wallet_balance_paise = 1000 where slug = 'safe-cafe'`);
    await send('POST', '/v1/owner/campaigns', { ...target, language: 'en', message: 'Chai at half price today', maxCostPaise: 90, requestId: crypto.randomUUID() }, owner);
    const made = await createAdmin(drizzle(client, { schema }), 'p', { email: 'pii@test.in', password: 'Correct-horse-battery-1' });
    const admin = `${COOKIE_NAME}=${await createSession(drizzle(client, { schema }), made.id, new Date())}`;

    const answers = await Promise.all([
      ...['tenant', 'games', 'vouchers/today', 'billing', 'analytics?days=30', 'campaigns'].map((path) =>
        send('GET', `/v1/owner/${path}`, undefined, owner),
      ),
      ...['tenants', 'campaigns', 'compliance/summary', 'compliance/logs?kind=consent', 'compliance/logs?kind=admin'].map(
        (path) => send('GET', `/v1/admin/${path}`, undefined, admin),
      ),
    ]);
    expect(answers.map((a) => a.status)).toEqual(answers.map(() => 200));
    const seen = JSON.stringify(answers.map((a) => a.body));
    const secrets = (
      await client.query<{ a: string | null; b: string; c: string }>(
        'select phone_encrypted_aes256 as a, phone_hmac as b, id::text as c from players',
      )
    ).rows.flatMap((row) => [row.a, row.b, row.c]);
    for (const secret of secrets) if (secret) expect(seen).not.toContain(secret);
    expect(seen).not.toMatch(/(?<!\d)9[0-9]{9}(?!\d)/);
  });

  it('sends nothing while the platform is closed, and refunds nothing either', async () => {
    const groups = queued.splice(0);
    const sent = () => devOutbox.list().filter((e) => e.body.kind === 'template').length;
    const before = sent();
    const consume = () =>
      consumeCampaigns(deps, env, {
        queue: 'phirse-campaigns',
        messages: groups.map((body) => ({ body, attempts: 1, ack: () => undefined, retry: () => undefined })),
      } as unknown as MessageBatch<CampaignMessage>);
    await client.query('update platform_config set is_platform_live = false');
    await consume();
    expect(sent()).toBe(before);
    await client.query('update platform_config set is_platform_live = true');
    await consume();
    expect(sent()).toBe(before + groups.flatMap((g) => g.recipientIds).length);
  });

  it('gives an erased player no offers, even after they come back without agreeing again', async () => {
    await client.query('update players set last_blasted_at = null');
    await client.query('update tenant_players set last_blasted_by_tenant_at = null');
    expect(await reach()).toBe(1);
    await send('POST', '/v1/privacy/erase/request', { phone, turnstileToken: 'ok' });
    expect((await send('POST', '/v1/privacy/erase/confirm', { phone, code: lastSent('whatsapp').code })).status).toBe(200);
    expect(await reach()).toBe(0);
    expect((await send('GET', '/v1/play/auth/session', undefined, player)).body.signedIn).toBe(false);

    // The same number signs up again without ticking the offers box.
    await askCode(phone);
    const back = await send('POST', '/v1/play/auth/verify-otp', {
      slug: 'safe-cafe',
      phone,
      code: lastSent('whatsapp').code,
      consent: { cafeMarketing: false, networkMarketing: false, ageConfirmed: true, textVersion: CONSENT_VERSION },
    });
    expect(back.status).toBe(200);
    expect(await reach()).toBe(0);
  });

  it('limits the copy helper to the Super-Admin number of tries a day', async () => {
    const keys: string[] = [];
    const strict = createApp({
      ...deps,
      hit: (_env, key, rules) => {
        keys.push(`${key} ${String(rules[0]?.limit)}/${String(rules[0]?.windowSeconds)}`);
        return Promise.resolve(key.startsWith('ai:') ? { allowed: false, retryAfterSeconds: 60 } : { allowed: true });
      },
    });
    const response = await strict.request(
      '/v1/owner/campaigns/improve-copy',
      { method: 'POST', headers: { cookie: owner, 'content-type': 'application/json' }, body: JSON.stringify({ draft: 'free biscuit', language: 'en' }) },
      env,
    );
    expect(response.status).toBe(429);
    expect(keys.some((key) => /^ai:\S+ 20\/86400$/.test(key))).toBe(true);
  });
});
