// The whole customer loop through the real routes: Google sign-in (mock mode), consent, play, deletion, offers and
// the 30-day erasure. Needs Postgres: run with `pnpm test:db`.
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
  type Voucher,
} from '@phirse/shared';
import { and, eq } from 'drizzle-orm';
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
import { googleSubHmac, optOutToken } from './crypto';
import { pgOpenDb } from './db/client';
import * as schema from './db/schema';
import { seed } from './db/seed';
import { createTestDatabase } from './db/test-db';
import type { AppDeps, Env } from './env';
import { purgeDeletedPlayers } from './privacy/purge';
import { devOutbox } from './providers';
import { encodeBase64UrlJson } from './providers/google';
import { SendError } from './providers/types';
import { indiaDay } from './time';

let client: pg.Client;
let drop: () => Promise<void>;
let app: ReturnType<typeof createApp>;
let deps: AppDeps;
const queued: CampaignMessage[] = [];
const photos = new Map<string, { body: Uint8Array; httpMetadata: { contentType: string } }>();

const PEPPER = 'player-pepper';
const ORIGIN = 'http://localhost:5173';
const CLIENT_ID = 'test-client-id.apps.googleusercontent.com';
const DAY_MS = 24 * 60 * 60 * 1000;
const CONSENT = { cafeMarketing: true, networkMarketing: false, ageConfirmed: true, textVersion: CONSENT_VERSION };

const env = {
  DEV_MOCK_MODE: 'true',
  PLAYER_HMAC_PEPPER: PEPPER,
  PLAYER_ORIGIN: ORIGIN,
  GOOGLE_CLIENT_ID: CLIENT_ID,
  GOOGLE_CLIENT_SECRET: 'test-secret',
  CAMPAIGN_QUEUE: {
    sendBatch: (messages: { body: CampaignMessage }[]) => {
      queued.push(...messages.map((m) => m.body));
      return Promise.resolve();
    },
  },
  IMAGES: {
    put: (key: string, value: Uint8Array, options: { httpMetadata: { contentType: string } }) => {
      photos.set(key, { body: value, httpMetadata: options.httpMetadata });
      return Promise.resolve();
    },
    get: (key: string) => Promise.resolve(photos.get(key) ?? null),
    delete: (key: string) => Promise.resolve(void photos.delete(key)),
  },
  PASSWORD_PEPPER: 'p',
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
    `insert into platform_pricing (plan_paise, configured_by_admin_id)
     select 99900, id from admins limit 1`,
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

/** The `name=value` part of the Set-Cookie header with this name, or '' when there is none. */
const cookieNamed = (setCookies: string[], name: string) =>
  setCookies.find((cookie) => cookie.startsWith(`${name}=`))?.split(';')[0] ?? '';

const emailsSent = () => devOutbox.list().filter((entry) => entry.provider === 'email');
const textOf = (body: Record<string, unknown> | undefined) => (typeof body?.text === 'string' ? body.text : '');
const lastEmail = () => textOf(emailsSent().at(-1)?.body);
const emailToken = () => lastEmail().split('#token=')[1] ?? '';
/** Offers are the emails that end with a stop link. Account emails do not. */
const offersSent = () => emailsSent().filter((entry) => textOf(entry.body).includes('/privacy#'));
const offersTo = (address: string) => offersSent().filter((entry) => entry.to === address);
/** The stop link is the last line of an offer. */
const stopLinkOf = (text: string) => text.split('\n').at(-1) ?? '';

/**
 * Signs in with Google as the browser does in mock mode: start, the mock consent form, then the callback.
 * Returns where the callback sent the browser and the session cookie it set (or '' when sign-in failed).
 */
async function googleSignIn(email: string, returnPath = '/') {
  const started = await app.request(`/v1/auth/google/start?return=${encodeURIComponent(returnPath)}`, {}, env);
  const pending = cookieNamed(started.headers.getSetCookie(), 'phirse_google');
  const params = new URL(started.headers.get('location') ?? '', ORIGIN).searchParams;
  const form = await app.request(
    '/v1/dev/google',
    {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ email, state: params.get('state') ?? '', nonce: params.get('nonce') ?? '' }),
    },
    env,
  );
  const callback = await app.request(form.headers.get('location') ?? '', { headers: { cookie: pending } }, env);
  return {
    location: callback.headers.get('location'),
    cookie: cookieNamed(callback.headers.getSetCookie(), 'phirse_player'),
  };
}

/** A player who has signed in and agreed to the cafe's offers. */
async function playerAt(slug: string, email: string) {
  const { cookie } = await googleSignIn(email, `/${slug}`);
  expect((await send('POST', `/v1/play/tenants/${slug}/consent`, CONSENT, cookie)).status).toBe(200);
  return cookie;
}

/** The player id for a mock Google account (the mock's `sub` is `mock-<email>`). */
async function playerId(email: string): Promise<string> {
  const { rows } = await client.query<{ id: string }>('select id from players where google_sub_hmac = $1', [
    await googleSubHmac(PEPPER, `mock-${email}`),
  ]);
  return rows[0]?.id ?? '';
}

interface PlayerRow {
  google_sub_hmac: string;
  email_encrypted_aes256: string | null;
  encryption_key_version: number | null;
  global_opt_out: boolean;
  erased_at: Date | null;
  delete_requested_at: Date | null;
}
const playerRow = async (id: string) =>
  (await client.query<PlayerRow>('select * from players where id = $1', [id])).rows[0];

async function deletionRequestedAt(email: string): Promise<Date> {
  const { rows } = await client.query<{ at: Date | null }>(
    'select delete_requested_at as at from players where google_sub_hmac = $1',
    [await googleSubHmac(PEPPER, `mock-${email}`)],
  );
  const at = rows[0]?.at;
  if (!at) throw new Error(`${email} has no deletion request`);
  return at;
}

const playerCount = async () => (await client.query<{ n: number }>('select count(*)::int as n from players')).rows[0]?.n ?? 0;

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

const ownerOf = async (slug: string) =>
  (await send('POST', '/v1/owner/auth/login', { email: `${slug}@test.in`, password: 'long-enough-password' })).cookie;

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

  it('keeps a cafe closed until a reward is set', async () => {
    expect((await send('GET', '/v1/owner/tenant')).status).toBe(401);
    const early = await googleSignIn('early@test.in', '/chai-corner');
    expect((await send('GET', '/v1/play/tenants/chai-corner', undefined, early.cookie)).body).toMatchObject({
      visitor: 'NEEDS_CONSENT',
      isOpen: false,
    });
    const noReward = await send('PATCH', '/v1/owner/games/perfect-pour', { isEnabled: true }, owner);
    expect(noReward.body.code).toBe('VALIDATION_ERROR');
    const set = await send('PATCH', '/v1/owner/games/perfect-pour', { isEnabled: true, rewardTitle: 'Free chai', maxPlaysPerPlayerPerDay: 20 }, owner);
    expect(set.body).toMatchObject({ isEnabled: true, dailyRedemptionLimit: 50, maxWinsPerPlayerPerDay: 1 });
    await send('PATCH', '/v1/owner/tenant', { staffPin: '4321' }, owner);
  });

  it('asks a new player for consent at a cafe, then stores it', async () => {
    const signedIn = await googleSignIn('alice@test.in', '/chai-corner');
    expect(signedIn.location).toBe('/chai-corner');
    player = signedIn.cookie;
    expect((await send('GET', '/v1/play/tenants/chai-corner', undefined, player)).body.visitor).toBe('NEEDS_CONSENT');
    expect((await send('POST', '/v1/play/tenants/chai-corner/consent', CONSENT, player)).status).toBe(200);

    const logs = await client.query(`select action from consent_audit_logs`);
    expect(logs.rows).toEqual([{ action: 'OPT_IN' }]);
    const stored = await client.query<{ email_encrypted_aes256: string | null; google_sub_hmac: string }>(
      `select email_encrypted_aes256, google_sub_hmac from players`,
    );
    for (const row of stored.rows) {
      expect(row.email_encrypted_aes256).not.toContain('alice@test.in');
      expect(row.google_sub_hmac).not.toContain('mock-alice');
    }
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

  it('gives one try a day unless the cafe allows more', async () => {
    await send('PATCH', '/v1/owner/games/perfect-pour', { maxPlaysPerPlayerPerDay: 1 }, owner);
    const once = await playerAt('chai-corner', 'once@test.in');
    const lost = await playRound(once, 'chai-corner', [0, 2000, 4000].map((startMs) => ({ startMs, holdMs: 1 })));
    expect(lost.body).toMatchObject({ outcome: 'LOSS', canRetry: false });
    expect((await playRound(once, 'chai-corner')).body.code).toBe('PLAY_LIMIT_REACHED');
    const page = await send('GET', '/v1/play/tenants/chai-corner', undefined, once);
    expect(page.body.games).toMatchObject([{ status: 'PLAYED_TODAY' }]);
    await send('PATCH', '/v1/owner/games/perfect-pour', { maxPlaysPerPlayerPerDay: 20 }, owner);
  });

  it('locks the PIN after three wrong tries, and the owner can still redeem by code', async () => {
    const page = await send('GET', '/v1/play/tenants/chai-corner', undefined, player);
    const voucher = page.body.voucher as { id: string; code: string };
    const pin = (value: string) => send('POST', `/v1/play/vouchers/${voucher.id}/redeem-pin`, { pin: value }, player);
    expect((await pin('0000')).body.code).toBe('PIN_INCORRECT');
    expect((await pin('0000')).body.code).toBe('PIN_INCORRECT');
    expect((await pin('0000')).body.code).toBe('PIN_LOCKED');
    expect((await pin('4321')).body.code).toBe('PIN_LOCKED');

    const stranger = (await googleSignIn('stranger@test.in', '/chai-corner')).cookie;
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
    const late = await playerAt('chai-corner', 'late@test.in');
    const started = await send('POST', '/v1/play/sessions/start', { slug: 'chai-corner', gameId: 'perfect-pour' }, late);
    const { sessionToken, seed: cupSeed } = started.body as unknown as StartSessionResponse;
    await client.query(`update tenants set status = 'SUSPENDED' where slug = 'chai-corner'`);
    const done = await send('POST', '/v1/play/sessions/complete', { sessionToken, telemetry: { pours: goodPours(cupSeed) } }, late);
    expect(done.body.code).toBe('CAFE_UNAVAILABLE');
    await client.query(`update tenants set status = 'ACTIVE' where slug = 'chai-corner'`);
  });

  it('holds the daily cap when two players win at once', async () => {
    await send('PATCH', '/v1/owner/games/perfect-pour', { dailyRedemptionLimit: 2 }, owner);
    const cap = [await playerAt('chai-corner', 'cap1@test.in'), await playerAt('chai-corner', 'cap2@test.in')];
    const results = await Promise.all(cap.map((cookie) => playRound(cookie, 'chai-corner')));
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
    const owner = await ownerOf('chai-corner');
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

  it('asks a signed-in player for consent at a new cafe, and signs out', async () => {
    const cookie = await playerAt('chai-corner', 'bob@test.in');
    const second = await newCafe('second-cafe');
    await send('POST', '/v1/owner/auth/verify-email', { token: emailToken() });
    await send('PATCH', '/v1/owner/games/perfect-pour', { isEnabled: true, rewardTitle: 'Free bun' }, second);
    const page = () => send('GET', '/v1/play/tenants/second-cafe', undefined, cookie);
    expect((await page()).body.visitor).toBe('NEEDS_CONSENT');
    const early = await send('POST', '/v1/play/sessions/start', { slug: 'second-cafe', gameId: 'perfect-pour' }, cookie);
    expect(early.body.code).toBe('CONSENT_REQUIRED');
    expect((await send('POST', '/v1/play/tenants/second-cafe/consent', CONSENT)).status).toBe(401);
    expect((await send('POST', '/v1/play/tenants/second-cafe/consent', CONSENT, cookie)).status).toBe(200);
    expect((await page()).body.visitor).toBe('READY');
    expect((await send('GET', '/v1/auth/session', undefined, cookie)).body).toEqual({ state: 'ACTIVE' });
    await send('POST', '/v1/auth/logout', undefined, cookie);
    // The old cookie is dead on the server, not only cleared in the browser.
    expect((await send('GET', '/v1/auth/session', undefined, cookie)).body).toEqual({ state: 'SIGNED_OUT' });
    expect((await page()).body.visitor).toBe('SIGNED_OUT');
  });
});

describe('Google sign-in', () => {
  /** Starts sign-in and returns the state cookie with the state and nonce that the mock form would carry. */
  async function start(returnPath: string) {
    const response = await app.request(`/v1/auth/google/start?return=${encodeURIComponent(returnPath)}`, {}, env);
    const params = new URL(response.headers.get('location') ?? '', ORIGIN).searchParams;
    return {
      cookie: cookieNamed(response.headers.getSetCookie(), 'phirse_google'),
      state: params.get('state') ?? '',
      nonce: params.get('nonce') ?? '',
    };
  }
  /** The ID token claims a Google reply would carry, with one thing changed by `overrides`. */
  const claimsFor = (nonce: string, overrides: Record<string, unknown> = {}) => ({
    iss: 'https://accounts.google.com',
    aud: CLIENT_ID,
    sub: 'google-sub-carol',
    email: 'carol@test.in',
    email_verified: true,
    nonce,
    exp: Math.floor(Date.now() / 1000) + 3600,
    ...overrides,
  });
  /** The browser coming back from Google with `claims` as the code. */
  const back = (pending: { cookie: string }, state: string, claims: Record<string, unknown>) =>
    app.request(
      `/v1/auth/google/callback?code=${encodeBase64UrlJson(claims)}&state=${state}`,
      { headers: { cookie: pending.cookie } },
      env,
    );
  /** A refused sign-in sends the browser to its return path with a flag, sets no session, and clears the state cookie. */
  function refused(response: Response, returnPath: string) {
    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(`${returnPath}?signin=failed`);
    expect(response.headers.getSetCookie().some((cookie) => cookie.startsWith('phirse_player='))).toBe(false);
    expect(response.headers.getSetCookie().some((cookie) => cookie.startsWith('phirse_google=;'))).toBe(true);
  }

  it('signs in and sends the browser back to where it started', async () => {
    const pending = await start('/chai-corner');
    const response = await back(pending, pending.state, claimsFor(pending.nonce));
    expect(response.headers.get('location')).toBe('/chai-corner');
    const session = response.headers.getSetCookie().find((cookie) => cookie.startsWith('phirse_player='));
    expect(session).toContain('Path=/v1');
    expect(session).toContain('HttpOnly');
  });

  it('refuses a wrong state, a wrong nonce, a wrong audience, an expired token and an unverified email', async () => {
    const pending = await start('/chai-corner');
    refused(await back(pending, 'forged-state-value-000000000', claimsFor(pending.nonce)), '/chai-corner');
    refused(await back(pending, pending.state, claimsFor('other-nonce-value-000000000')), '/chai-corner');
    refused(await back(pending, pending.state, claimsFor(pending.nonce, { aud: 'someone-elses-app' })), '/chai-corner');
    refused(await back(pending, pending.state, claimsFor(pending.nonce, { exp: Math.floor(Date.now() / 1000) - 60 })), '/chai-corner');
    refused(await back(pending, pending.state, claimsFor(pending.nonce, { email_verified: false })), '/chai-corner');
    refused(await back(pending, pending.state, claimsFor(pending.nonce, { iss: 'https://evil.example' })), '/chai-corner');
  });

  it('refuses a return with no state cookie, and sends it to the home page', async () => {
    const pending = await start('/chai-corner');
    const response = await back({ cookie: '' }, pending.state, claimsFor(pending.nonce));
    expect(response.headers.get('location')).toBe('/?signin=failed');
  });

  it('never sends the browser anywhere but the home page, a cafe or the privacy page', async () => {
    const outside = await start('https://evil.example');
    expect((await back(outside, outside.state, claimsFor(outside.nonce, { sub: 'redirect-1', email: 'r1@test.in' }))).headers.get('location')).toBe('/');
    const protocolRelative = await start('//evil.example/x');
    expect((await back(protocolRelative, protocolRelative.state, claimsFor(protocolRelative.nonce, { sub: 'redirect-2', email: 'r2@test.in' }))).headers.get('location')).toBe('/');
    const privacy = await start('/privacy');
    expect((await back(privacy, privacy.state, claimsFor(privacy.nonce, { sub: 'redirect-3', email: 'r3@test.in' }))).headers.get('location')).toBe('/privacy');
  });

  it('lets only existing players in while the platform is closed', async () => {
    await client.query('update platform_config set is_platform_live = false');
    try {
      const newcomer = await start('/chai-corner');
      refused(await back(newcomer, newcomer.state, claimsFor(newcomer.nonce, { sub: 'closed-newcomer', email: 'newcomer@test.in' })), '/chai-corner');
      const known = await start('/chai-corner');
      const response = await back(known, known.state, claimsFor(known.nonce, { sub: 'mock-alice@test.in', email: 'alice@test.in' }));
      expect(response.headers.get('location')).toBe('/chai-corner');
      expect(response.headers.getSetCookie().some((cookie) => cookie.startsWith('phirse_player='))).toBe(true);
    } finally {
      await client.query('update platform_config set is_platform_live = true');
    }
  });

  it('has no mock sign-in page outside mock mode', async () => {
    const live = { ...env, DEV_MOCK_MODE: 'false' } as Env;
    expect((await app.request('/v1/dev/google?state=abc&nonce=def', {}, live)).status).toBe(404);
    const form = new URLSearchParams({ email: 'x@test.in', state: 'abc', nonce: 'def' });
    expect((await app.request('/v1/dev/google', { method: 'POST', body: form }, live)).status).toBe(404);
  });
});

describe('account deletion', () => {
  let leaverId = '';
  let baseline = 0;
  const estimate = async () =>
    Number((await send('POST', '/v1/owner/campaigns/estimate', { scope: 'CAFE_ONLY', segment: 'ALL' }, await ownerOf('chai-corner'))).body.recipientCount);

  it('ends every session on request, clears the cookie and takes the player out of offers', async () => {
    const cookie = await playerAt('chai-corner', 'leaver@test.in');
    leaverId = await playerId('leaver@test.in');
    baseline = await estimate();
    const response = await app.request('/v1/privacy/delete', { method: 'POST', headers: { cookie } }, env);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
    const cleared = response.headers.getSetCookie().find((c) => c.startsWith('phirse_player='));
    expect(cleared).toMatch(/^phirse_player=;/);
    expect(cleared).toContain('Max-Age=0');
    expect((await send('GET', '/v1/auth/session', undefined, cookie)).body).toEqual({ state: 'SIGNED_OUT' });
    const db = drizzle(client, { schema });
    expect(await db.select().from(schema.playerSessions).where(eq(schema.playerSessions.playerId, leaverId))).toEqual([]);
    expect(await estimate()).toBe(baseline - 1);
  });

  it('shows the cooldown on sign-in, and refuses play, consent and a second request until restored', async () => {
    const { cookie } = await googleSignIn('leaver@test.in', '/chai-corner');
    const requested = await deletionRequestedAt('leaver@test.in');
    const deletionDate = indiaDay(new Date(requested.getTime() + 30 * DAY_MS));
    expect((await send('GET', '/v1/auth/session', undefined, cookie)).body).toEqual({ state: 'DELETION_PENDING', deletionDate });
    expect((await send('GET', '/v1/play/tenants/chai-corner', undefined, cookie)).body).toMatchObject({
      visitor: 'DELETION_PENDING',
      deletionDate,
      voucher: null,
    });
    expect((await send('POST', '/v1/play/tenants/chai-corner/consent', CONSENT, cookie)).body.code).toBe('ACCOUNT_DELETION_PENDING');
    expect((await send('POST', '/v1/play/sessions/start', { slug: 'chai-corner', gameId: 'perfect-pour' }, cookie)).body.code).toBe(
      'ACCOUNT_DELETION_PENDING',
    );
    expect((await send('POST', '/v1/privacy/delete', undefined, cookie)).body.code).toBe('ACCOUNT_DELETION_PENDING');
    expect(await estimate()).toBe(baseline - 1);
  });

  it('restores on request, and the consents stay as they were', async () => {
    const { cookie } = await googleSignIn('leaver@test.in', '/chai-corner');
    expect((await send('POST', '/v1/privacy/restore', undefined, cookie)).body).toEqual({ ok: true });
    expect((await send('GET', '/v1/auth/session', undefined, cookie)).body).toEqual({ state: 'ACTIVE' });
    expect((await send('GET', '/v1/play/tenants/chai-corner', undefined, cookie)).body.visitor).toBe('READY');
    // The cafe's daily reward cap was used up by an earlier test; lift it so that this player can play again.
    await send('PATCH', '/v1/owner/games/perfect-pour', { dailyRedemptionLimit: 50 }, await ownerOf('chai-corner'));
    expect((await send('POST', '/v1/play/sessions/start', { slug: 'chai-corner', gameId: 'perfect-pour' }, cookie)).status).toBe(200);
    const db = drizzle(client, { schema });
    const rows = await db.select().from(schema.tenantPlayers).where(eq(schema.tenantPlayers.playerId, leaverId));
    expect(rows.map((row) => row.consentCafeMarketing)).toEqual([true]);
    expect(await estimate()).toBe(baseline);
  });
});

describe('erasure after 30 days', () => {
  // A fixed clock: the database's and this machine's clocks differ, so the purge is driven by dates, not by Date.now().
  const NOW = new Date('2026-06-30T12:00:00Z');
  const daysBefore = (days: number) => new Date(NOW.getTime() - days * DAY_MS);
  let oldId = '';
  let recentId = '';
  let restoredId = '';

  /** The player asks to delete, then the request is dated `when`. */
  async function requestDeletionOn(email: string, when: Date): Promise<string> {
    const cookie = await playerAt('chai-corner', email);
    expect((await send('POST', '/v1/privacy/delete', undefined, cookie)).body).toEqual({ ok: true });
    await client.query('update players set delete_requested_at = $1 where google_sub_hmac = $2', [
      when,
      await googleSubHmac(PEPPER, `mock-${email}`),
    ]);
    return playerId(email);
  }

  it('erases only the accounts asked to go 30 or more days ago, and not one restored before the purge', async () => {
    oldId = await requestDeletionOn('old@test.in', daysBefore(31));
    // Signing in again during the wait leaves a live session, which the purge must end.
    await googleSignIn('old@test.in', '/chai-corner');
    recentId = await requestDeletionOn('recent@test.in', daysBefore(29));
    restoredId = await requestDeletionOn('changed@test.in', daysBefore(31));
    const changed = await googleSignIn('changed@test.in', '/chai-corner');
    expect((await send('POST', '/v1/privacy/restore', undefined, changed.cookie)).body).toEqual({ ok: true });

    const db = drizzle(client, { schema });
    const before = await db.select().from(schema.consentAuditLogs).where(eq(schema.consentAuditLogs.playerId, oldId));
    expect(before.some((log) => log.ipHash !== null)).toBe(true);

    expect(await purgeDeletedPlayers(db, NOW)).toBe(1);

    const erased = await playerRow(oldId);
    expect(erased).toMatchObject({ email_encrypted_aes256: null, encryption_key_version: null, global_opt_out: true });
    expect(erased?.google_sub_hmac.startsWith('erased:')).toBe(true);
    expect(erased?.erased_at).toBeInstanceOf(Date);
    expect(await db.select().from(schema.playerSessions).where(eq(schema.playerSessions.playerId, oldId))).toEqual([]);
    const offers = await db.select().from(schema.tenantPlayers).where(eq(schema.tenantPlayers.playerId, oldId));
    expect(offers.map((row) => [row.consentCafeMarketing, row.consentNetworkMarketing])).toEqual([[false, false]]);
    const logs = await db.select().from(schema.consentAuditLogs).where(eq(schema.consentAuditLogs.playerId, oldId));
    expect(logs.map((log) => log.action).sort()).toEqual(['ERASURE', 'OPT_IN']);
    for (const log of logs) {
      expect(log.ipHash).toBeNull();
      expect(log.userAgent).toBeNull();
    }

    expect(await playerRow(recentId)).toMatchObject({ erased_at: null, global_opt_out: false });
    expect((await playerRow(recentId))?.email_encrypted_aes256).not.toBeNull();
    expect(await playerRow(restoredId)).toMatchObject({ erased_at: null, delete_requested_at: null });
  });

  it('changes nothing on a second run', async () => {
    const db = drizzle(client, { schema });
    const erasedAt = (await playerRow(oldId))?.erased_at;
    expect(await purgeDeletedPlayers(db, NOW)).toBe(0);
    expect((await playerRow(oldId))?.erased_at).toEqual(erasedAt);
    const erasures = await db
      .select()
      .from(schema.consentAuditLogs)
      .where(and(eq(schema.consentAuditLogs.playerId, oldId), eq(schema.consentAuditLogs.action, 'ERASURE')));
    expect(erasures).toHaveLength(1);
  });

  it('creates a fresh account when the same Google account signs in after the erasure', async () => {
    const before = await playerCount();
    const signedIn = await googleSignIn('old@test.in', '/chai-corner');
    expect((await send('GET', '/v1/auth/session', undefined, signedIn.cookie)).body).toEqual({ state: 'ACTIVE' });
    expect(await playerCount()).toBe(before + 1);
    expect(await playerId('old@test.in')).not.toBe(oldId);
  });
});

describe('consent log stays append-only', () => {
  it('lets the erasure clear only the IP hash and the browser type', async () => {
    const { rows } = await client.query<{ id: string }>(
      `insert into consent_audit_logs (player_id, action, scope, consent_text_version, ip_hash, user_agent, created_at)
       select id, 'OPT_IN', 'CAFE_ONLY', $1, 'hash-1', 'agent-1', '2026-06-01T00:00:00Z'
       from players where erased_at is null limit 1
       returning id`,
      [CONSENT_VERSION],
    );
    const id = rows[0]?.id ?? '';

    await expect(client.query(`update consent_audit_logs set action = 'OPT_OUT' where id = $1`, [id])).rejects.toThrow(/append-only/);
    await expect(client.query(`update consent_audit_logs set scope = 'NETWORK_ALL' where id = $1`, [id])).rejects.toThrow(/append-only/);
    await expect(client.query(`update consent_audit_logs set consent_text_version = 'old' where id = $1`, [id])).rejects.toThrow(
      /append-only/,
    );
    await expect(client.query(`update consent_audit_logs set created_at = now() where id = $1`, [id])).rejects.toThrow(/append-only/);
    await expect(client.query(`update consent_audit_logs set ip_hash = 'hash-2' where id = $1`, [id])).rejects.toThrow(/only allows/);
    await expect(client.query(`update consent_audit_logs set user_agent = 'agent-2' where id = $1`, [id])).rejects.toThrow(/only allows/);
    await expect(client.query(`delete from consent_audit_logs where id = $1`, [id])).rejects.toThrow(/append-only/);

    await client.query(`update consent_audit_logs set ip_hash = null, user_agent = null where id = $1`, [id]);
    const { rows: cleared } = await client.query<{ ip_hash: string | null; user_agent: string | null; action: string }>(
      'select ip_hash, user_agent, action from consent_audit_logs where id = $1',
      [id],
    );
    expect(cleared).toEqual([{ ip_hash: null, user_agent: null, action: 'OPT_IN' }]);
  });
});

describe('offers by email', () => {
  let owner = '';
  const addresses = ['a1@test.in', 'a2@test.in', 'a3@test.in'];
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
  const create = (requestId: string = crypto.randomUUID(), scope = 'CAFE_ONLY') =>
    send('POST', '/v1/owner/campaigns', { scope, segment: 'ALL', language: 'en', message: text, requestId }, owner);
  const list = async () => (await send('GET', '/v1/owner/campaigns', undefined, owner)).body as unknown as CampaignsResponse;
  const latest = async () => (await list()).campaigns[0];

  beforeAll(async () => {
    owner = await newCafe('offer-cafe');
    await send('POST', '/v1/owner/auth/verify-email', { token: emailToken() });
    await send('PATCH', '/v1/owner/games/perfect-pour', { isEnabled: true, rewardTitle: 'Free chai' }, owner);
    for (const address of addresses) await playerAt('offer-cafe', address);
    await rest();
  });

  it('sends each player one email with a stop link, once per request, and retries when the provider asks', async () => {
    const estimate = await send('POST', '/v1/owner/campaigns/estimate', { scope: 'CAFE_ONLY', segment: 'ALL' }, owner);
    expect(estimate.body).toMatchObject({ recipientCount: 3, sendNowCount: 3, waitingCount: 0 });
    const requestId = crypto.randomUUID();
    const [first, second] = await Promise.all([create(requestId), create(requestId)]);
    expect(first.body.id).toBe(second.body.id);

    vi.spyOn(devOutbox, 'add').mockImplementationOnce(() => {
      throw new SendError('rate_limited');
    });
    expect(await consume()).toBe(1);
    expect(await consume()).toBe(0);
    expect(offersSent()).toHaveLength(3);
    expect(await latest()).toMatchObject({ status: 'COMPLETED', progress: { sent: 3, skipped: 0 } });
    expect((await create()).body.code).toBe('NO_AUDIENCE');

    const mail = offersTo('a1@test.in')[0];
    expect(mail?.provider).toBe('email');
    expect(mail?.body.subject).toBeTypeOf('string');
    const a1 = await playerId('a1@test.in');
    expect(stopLinkOf(textOf(mail?.body))).toBe(`${ORIGIN}/privacy#token=${await optOutToken(PEPPER, a1)}`);
  });

  it('stops offers from the link in an earlier email, with no sign-in, and skips the player whose stop came after the campaign', async () => {
    await rest();
    await create();
    const token = stopLinkOf(textOf(offersTo('a1@test.in')[0]?.body)).split('#token=')[1] ?? '';
    const a1 = await playerId('a1@test.in');
    expect((await send('POST', '/v1/privacy/opt-out', { token: await optOutToken('wrong-pepper', a1) })).body.code).toBe('LINK_INVALID');
    expect((await send('POST', '/v1/privacy/opt-out', { token })).status).toBe(200);
    expect((await send('POST', '/v1/privacy/opt-out', { token })).status).toBe(200);
    const optOuts = await client.query(`select 1 from consent_audit_logs where player_id = $1 and action = 'OPT_OUT'`, [a1]);
    expect(optOuts.rows).toHaveLength(1);

    const sentBefore = offersSent().length;
    await consume();
    expect(offersSent()).toHaveLength(sentBefore + 2);
    expect(offersTo('a1@test.in')).toHaveLength(1);
    expect(await latest()).toMatchObject({ recipientCount: 3, progress: { sent: 2, skipped: 1 } });
  });

  it('reaches a player once when two campaigns race for them', async () => {
    await rest();
    const before = offersSent().length;
    const perAddress = () => addresses.map((address) => offersTo(address).length);
    const beforeEach = perAddress();
    await create();
    await create();
    const groups = queued.splice(0);
    await Promise.all(
      groups.map((group) =>
        consumeCampaigns(deps, env, {
          queue: 'phirse-campaigns',
          messages: [{ body: group, attempts: 1, ack: () => undefined, retry: () => undefined }],
        } as unknown as MessageBatch<CampaignMessage>),
      ),
    );
    // a1 stopped earlier, so the two other players get one email each.
    expect(offersSent().length - before).toBe(2);
    // The first address stopped earlier and gets nothing; each of the other two gets exactly one.
    expect(perAddress().map((count, i) => count - (beforeEach[i] ?? 0))).toEqual([0, 1, 1]);
  });

  it('drops what was interrupted or given up, and queues again what was never queued', async () => {
    await rest();
    await create();
    const [group] = queued.splice(0);
    const [first] = group?.recipientIds ?? [];
    await client.query(`update campaign_recipients set claimed_at = now() - interval '11 minutes' where id = $1`, [first]);
    await client.query(`update campaign_recipients set updated_at = now() - interval '2 hours' where id <> $1 and status = 'QUEUED'`, [first]);
    await sweepCampaigns(deps, env);
    expect(queued.flatMap((m) => m.recipientIds)).toHaveLength(1);
    await consume(DEAD_LETTER_QUEUE);
    expect(await latest()).toMatchObject({ status: 'COMPLETED', progress: { failed: 2 } });
  });

  it('sends a network offer only to players who agreed, and waits for approval', async () => {
    await rest();
    await client.query(
      `update tenant_players set consent_network_marketing = true
       where tenant_id = (select id from tenants where slug = 'offer-cafe')`,
    );
    const estimate = await send('POST', '/v1/owner/campaigns/estimate', { scope: 'NETWORK_ALL', segment: 'ALL' }, owner);
    // Three players agreed to network offers; one of them has said STOP.
    expect(estimate.body.recipientCount).toBe(2);
    expect((await create(undefined, 'NETWORK_ALL')).status).toBe(201);
    expect(queued).toHaveLength(0);
    expect(await latest()).toMatchObject({ status: 'PENDING_APPROVAL' });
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

    const translate = (to: string) => send('POST', '/v1/owner/campaigns/translate', { text: 'Free biscuit with chai', to }, owner);
    expect((await translate('ta-IN')).body.text).toBe('[ta-IN] Free biscuit with chai');
    expect((await translate('fr-FR')).status).toBe(400);
    await client.query('update platform_config set sarvam_enabled = false');
    expect((await translate('ta-IN')).body.code).toBe('AI_UNAVAILABLE');
    await client.query('update platform_config set sarvam_enabled = true');
  });

  it('skips a player who asked to delete after the campaign was queued, without retrying, and puts them back after', async () => {
    await rest();
    await create();
    const { cookie } = await googleSignIn('a2@test.in', '/offer-cafe');
    expect((await send('POST', '/v1/privacy/delete', undefined, cookie)).body).toEqual({ ok: true });

    const sentBefore = offersSent().length;
    const toA2 = offersTo('a2@test.in').length;
    expect(await consume()).toBe(0);
    expect(offersSent()).toHaveLength(sentBefore + 1);
    expect(offersTo('a2@test.in')).toHaveLength(toA2);
    expect(await latest()).toMatchObject({ progress: { sent: 1, skipped: 1 } });

    const pending = await googleSignIn('a2@test.in', '/offer-cafe');
    expect((await send('POST', '/v1/privacy/restore', undefined, pending.cookie)).body).toEqual({ ok: true });
  });
});

describe('campaign approval', () => {
  it('sends an approved network offer once and leaves a rejected one unsent', async () => {
    const made = await createAdmin(drizzle(client, { schema }), 'p', { email: 'moderator@test.in', password: 'Correct-horse-battery-1' });
    const admin = `${COOKIE_NAME}=${await createSession(drizzle(client, { schema }), made.id, new Date())}`;
    const queue = async () =>
      adminCampaignsResponseSchema.parse((await send('GET', '/v1/admin/campaigns', undefined, admin)).body);
    const review = (id: string, decision: string) => send('POST', `/v1/admin/campaigns/${id}/review`, { decision }, admin);

    queued.length = 0;
    // A rename after asking must not change what the Super-Admin reads: the old name is what would be sent.
    await client.query(`update tenants set name = 'Renamed' where slug = 'offer-cafe'`);
    const [waiting] = (await queue()).pending;
    expect(waiting).toMatchObject({ cafeSlug: 'offer-cafe', recipientCount: 2 });
    expect(waiting?.preview).toContain('Hello from Cafe offer-cafe!');
    expect((await review(waiting?.id ?? '', 'REJECT')).status).toBe(200);
    expect((await review(waiting?.id ?? '', 'APPROVE')).body.code).toBe('CONFLICT');
    expect(queued).toHaveLength(0);

    await client.query('update players set last_blasted_at = null, last_network_blast_at = null');
    await client.query('update tenant_players set last_blasted_by_tenant_at = null');
    const owner = await send('POST', '/v1/owner/auth/login', { email: 'offer-cafe@test.in', password: 'long-enough-password' });
    const message = 'आज चाय के साथ बिस्कुट मुफ़्त';
    await send(
      'POST',
      '/v1/owner/campaigns',
      { scope: 'NETWORK_ALL', segment: 'ALL', language: 'hi', message, requestId: crypto.randomUUID() },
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
    await send('PATCH', '/v1/owner/games/perfect-pour', { isEnabled: true, rewardTitle: 'Free chai', maxPlaysPerPlayerPerDay: 20 }, owner);
    await send('PATCH', '/v1/owner/tenant', { staffPin: '2468' }, owner);
    player = await playerAt('safe-cafe', 'safe@test.in');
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

  it('keeps a voucher for the days the cafe chose, fixed at the win, and shows the one that ends first', async () => {
    const page = async () => (await send('GET', '/v1/play/tenants/safe-cafe', undefined, player)).body.voucher as Voucher;
    /** India calendar days from today to the day the voucher ends. */
    const daysLeft = (voucher: Voucher) => Math.round((Date.parse(indiaDay(new Date(voucher.expiresAt))) - Date.parse(indiaDay(new Date()))) / DAY_MS);
    const set = (patch: object) => send('PATCH', '/v1/owner/games/perfect-pour', patch, owner);
    const first = await page();

    expect((await set({ voucherValidDays: 0 })).status).toBe(400);
    expect((await set({ voucherValidDays: 31 })).status).toBe(400);
    expect((await set({ voucherValidDays: 7, maxWinsPerPlayerPerDay: 3 })).body).toMatchObject({ voucherValidDays: 7 });
    // The voucher won before the change still ends today.
    expect(daysLeft((await page()))).toBe(0);

    await playRound(player, 'safe-cafe');
    expect((await page()).id).toBe(first.id);
    // Yesterday's voucher that is still valid is found again; one that has ended is not.
    await client.query(`update vouchers set created_at = created_at - interval '2 days' where tenant_id = (select id from tenants where slug = 'safe-cafe')`);
    await client.query(`update vouchers set expires_at = now() - interval '1 second' where id = $1`, [first.id]);
    const kept = (await page());
    expect(kept.id).not.toBe(first.id);
    expect(daysLeft(kept)).toBe(6);
    await client.query(`update vouchers set expires_at = now() + interval '30 days', status = 'ACTIVE' where id = $1`, [first.id]);
    expect((await page()).id).toBe(kept.id);
    await client.query(`delete from vouchers where id = $1`, [kept.id]);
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
      const at = (days: number | null) => (days === null ? null : new Date(Date.now() - days * DAY_MS + 60_000));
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

  it('shows neither Partner nor Super-Admin a player email, its hash or its ciphertext', async () => {
    await client.query('update players set last_blasted_at = null');
    await client.query('update tenant_players set last_blasted_by_tenant_at = null');
    await send('POST', '/v1/owner/campaigns', { ...target, language: 'en', message: 'Chai at half price today', requestId: crypto.randomUUID() }, owner);
    const made = await createAdmin(drizzle(client, { schema }), 'p', { email: 'pii@test.in', password: 'Correct-horse-battery-1' });
    const admin = `${COOKIE_NAME}=${await createSession(drizzle(client, { schema }), made.id, new Date())}`;

    const answers = await Promise.all([
      ...['tenant', 'games', 'vouchers/today', 'billing', 'analytics?days=30', 'campaigns'].map((path) =>
        send('GET', `/v1/owner/${path}`, undefined, owner),
      ),
      ...['tenants', 'campaigns', 'compliance/summary', 'compliance/logs?kind=consent', 'compliance/logs?kind=admin'].map((path) =>
        send('GET', `/v1/admin/${path}`, undefined, admin),
      ),
    ]);
    expect(answers.map((a) => a.status)).toEqual(answers.map(() => 200));
    const seen = JSON.stringify(answers.map((a) => a.body));
    const secrets = (
      await client.query<{ a: string | null; b: string; c: string }>(
        'select email_encrypted_aes256 as a, google_sub_hmac as b, id::text as c from players',
      )
    ).rows.flatMap((row) => [row.a, row.b, row.c]);
    for (const secret of secrets) if (secret) expect(seen).not.toContain(secret);
    expect(seen).not.toContain('safe@test.in');
    expect(seen).not.toContain('mock-');
  });

  it('sends nothing while the platform is closed', async () => {
    const groups = queued.splice(0);
    const before = offersSent().length;
    const consume = () =>
      consumeCampaigns(deps, env, {
        queue: 'phirse-campaigns',
        messages: groups.map((body) => ({ body, attempts: 1, ack: () => undefined, retry: () => undefined })),
      } as unknown as MessageBatch<CampaignMessage>);
    await client.query('update platform_config set is_platform_live = false');
    await consume();
    expect(offersSent()).toHaveLength(before);
    await client.query('update platform_config set is_platform_live = true');
    await consume();
    expect(offersSent()).toHaveLength(before + groups.flatMap((g) => g.recipientIds).length);
  });

  it('keeps a player who asked to delete out of offers, until they restore', async () => {
    await client.query('update players set last_blasted_at = null');
    await client.query('update tenant_players set last_blasted_by_tenant_at = null');
    expect(await reach()).toBe(1);
    expect((await send('POST', '/v1/privacy/delete', undefined, player)).body).toEqual({ ok: true });
    expect(await reach()).toBe(0);
    const pending = await googleSignIn('safe@test.in', '/safe-cafe');
    expect(await reach()).toBe(0);
    expect((await send('POST', '/v1/privacy/restore', undefined, pending.cookie)).body).toEqual({ ok: true });
    expect(await reach()).toBe(1);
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
  const buy = async () => {
    const result = await send('POST', '/v1/owner/billing/subscribe', { expectedFinalPaise: 99_900 }, owner);
    const order = result.body.order as { checkout: string; orderId: string };
    expect(order.checkout).toBe('mock');
    return order.orderId;
  };
  const summary = async () => (await send('GET', '/v1/owner/billing', undefined, owner)).body as unknown as BillingSummary;
  const paidUntil = (days: number) =>
    client.query(`update tenants set plan_paid_until = $1 where slug = 'money-cafe'`, [
      indiaDay(new Date(Date.now() + days * DAY_MS)),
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

    const order = await buy();
    expect((await summary()).plan.state).toBe('UNPAID');
    expect(await webhook(order, 'forged')).toBe(401);
    expect(await webhook('order_unknown')).toBe(200);
    expect(await Promise.all([webhook(order), webhook(order), webhook(order)])).toEqual([200, 200, 200]);
    expect((await summary()).plan).toMatchObject({ state: 'PAID', paidUntil: await monthFrom(indiaDay(new Date())) });
    expect(await isOpen()).toBe(true);
  });

  it('adds a month to a running plan', async () => {
    const first = (await summary()).plan.paidUntil ?? '';
    await webhook(await buy());
    expect((await summary()).plan.paidUntil).toBe(await monthFrom(first));
  });

  it('serves through the seven grace days, then stops new rounds but not one already started', async () => {
    const player = await playerAt('money-cafe', 'grace@test.in');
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
    expect(cafe).toMatchObject({ slug: 'money-cafe', status: 'ACTIVE' });
    expect(adminTenantsResponseSchema.strict().safeParse(list.body).success).toBe(true);

    const patch = (status: string) => send('PATCH', `/v1/admin/tenants/${cafe?.id ?? ''}`, { status }, admin);
    await client.query(`update tenants set plan_paid_until = current_date + 30 where slug = 'money-cafe'`);
    expect((await patch('SUSPENDED')).body.status).toBe('SUSPENDED');
    expect((await send('GET', '/v1/play/tenants/money-cafe')).body.isOpen).toBe(false);
    expect((await patch('ACTIVE')).body.status).toBe('ACTIVE');
    expect((await send('GET', '/v1/play/tenants/money-cafe')).body.isOpen).toBe(true);
  });

  it('shows the audit logs and the compliance summary, without contact details', async () => {
    const logs = async (kind: string) =>
      complianceLogsResponseSchema.parse((await send('GET', `/v1/admin/compliance/logs?kind=${kind}`, undefined, admin)).body);
    const consent = await logs('consent');
    expect(consent.logs.length).toBeGreaterThan(0);
    expect(JSON.stringify(consent)).not.toContain('@test.in');
    expect((await logs('admin')).logs.map((row) => ('action' in row ? row.action : ''))).toContain('TENANT_SUSPENDED');

    const summary = complianceSummarySchema.parse((await send('GET', '/v1/admin/compliance/summary', undefined, admin)).body);
    expect(summary.players).toBeGreaterThan(0);
    expect(summary.optedOut).toBeGreaterThan(0);
    expect(summary.erased).toBeGreaterThan(0);
  });
});

describe('analytics', () => {
  it('counts one cafe only, and reaches only players who agreed and are outside both pauses', async () => {
    const owner = await newCafe('count-cafe');
    await send('POST', '/v1/owner/auth/verify-email', { token: emailToken() });
    await send('PATCH', '/v1/owner/games/perfect-pour', { isEnabled: true, rewardTitle: 'Free chai' }, owner);
    await send('GET', '/v1/play/tenants/count-cafe');
    const player = await playerAt('count-cafe', 'count@test.in');
    await playRound(player, 'count-cafe');

    const counts = async () =>
      analyticsSchema.parse((await send('GET', '/v1/owner/analytics?days=1', undefined, owner)).body);
    expect(await counts()).toEqual({
      days: 1,
      funnel: { scans: 1, played: 1, wins: 1, redeemed: 0 },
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

describe('staff PIN guessing', () => {
  let owner = '';

  beforeAll(async () => {
    owner = await newCafe('pin-cafe');
    await send('POST', '/v1/owner/auth/verify-email', { token: emailToken() });
    await send('PATCH', '/v1/owner/games/perfect-pour', { isEnabled: true, rewardTitle: 'Free chai' }, owner);
    await send('PATCH', '/v1/owner/tenant', { staffPin: '2468' }, owner);
  });

  /** A player who has won one voucher at the cafe, and that voucher's id. */
  async function winner(email: string) {
    const cookie = await playerAt('pin-cafe', email);
    expect((await playRound(cookie, 'pin-cafe')).body.outcome).toBe('WIN');
    const page = await send('GET', '/v1/play/tenants/pin-cafe', undefined, cookie);
    return { cookie, voucherId: (page.body.voucher as { id: string; code: string }).id, code: (page.body.voucher as { code: string }).code };
  }
  const tryPin = (voucherId: string, cookie: string, pin: string) => send('POST', `/v1/play/vouchers/${voucherId}/redeem-pin`, { pin }, cookie);

  it('counts every wrong PIN against the cafe for the day, including ones that never lock a voucher', async () => {
    const todays = async () =>
      (
        await client.query<{ n: number }>(
          `select count(*)::int as n from pin_lockouts l join tenants t on t.id = l.tenant_id where t.slug = 'pin-cafe' and l.locked_at > now() - interval '1 hour'`,
        )
      ).rows[0]?.n;
    const fill = (n: number, age: string) =>
      client.query(
        `insert into pin_lockouts (tenant_id, locked_at) select t.id, now() - $2::interval from tenants t, generate_series(1, $1::int) where t.slug = 'pin-cafe'`,
        [n, age],
      );
    await fill(100, '2 days');

    // A right PIN leaves nothing behind.
    const honest = await winner('pin-honest@test.in');
    expect((await tryPin(honest.voucherId, honest.cookie, '2468')).status).toBe(200);
    expect(await todays()).toBe(0);

    const guesser = await winner('pin-first@test.in');
    await tryPin(guesser.voucherId, guesser.cookie, '0000');
    await tryPin(guesser.voucherId, guesser.cookie, '0000');
    expect(await todays()).toBe(2);
    await fill(58, '0 seconds');

    // The next player cannot guess at all, not even with the right PIN, and is told why.
    const blocked = await winner('pin-blocked@test.in');
    const refused = await tryPin(blocked.voucherId, blocked.cookie, '2468');
    expect(refused.status).toBe(423);
    expect(refused.body).toMatchObject({ code: 'PIN_LOCKED' });
    expect(String(refused.body.message)).toMatch(/today/);
    expect(await todays()).toBe(60);
    expect(await client.query(`select 1 from vouchers where id = $1 and status = 'ACTIVE'`, [blocked.voucherId])).toMatchObject({ rowCount: 1 });

    // The counter still works through the dashboard, by code.
    const byCode = await send('POST', '/v1/owner/vouchers/redeem-code', { code: blocked.code }, owner);
    expect(byCode.status).toBe(200);
  }, 60_000);
});
