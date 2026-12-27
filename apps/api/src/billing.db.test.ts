// Needs Postgres: run with `pnpm test:db`.
import { drizzle } from 'drizzle-orm/node-postgres';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { COOKIE_NAME } from './admin/auth';
import { createAdmin } from './admin/create-admin';
import { createSession } from './admin/sessions';
import { createApp } from './app';
import { COUPON_PROBLEM_TEXT } from './coupons';
import { pgOpenDb } from './db/client';
import { seed } from './db/seed';
import * as schema from './db/schema';
import { createTestDatabase } from './db/test-db';
import type { Env } from './env';

/** `failNext` fails the next order call; `unpaid` makes Razorpay read every order as not yet captured. */
const razorpay = vi.hoisted(() => ({ failNext: false, unpaid: false }));
vi.mock('./providers', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./providers')>();
  return {
    ...actual,
    createProviders: (env: Env) => {
      const providers = actual.createProviders(env);
      const real = providers.payments;
      return {
        ...providers,
        payments: {
          ...providers.payments,
          createOrder: (amountPaise: number, receipt: string) => {
            if (razorpay.failNext) {
              razorpay.failNext = false;
              return Promise.reject(new Error('razorpay down'));
            }
            return real.createOrder(amountPaise, receipt);
          },
          isOrderPaid: (orderId: string) => (razorpay.unpaid ? Promise.resolve(false) : real.isOrderPaid(orderId)),
        },
      };
    },
  };
});

let client: pg.Client;
let drop: () => Promise<void>;
let app: ReturnType<typeof createApp>;
let adminCookie: string;
let adminId: string;

const env = {
  DEV_MOCK_MODE: 'true',
  PASSWORD_PEPPER: 'p',
  DASHBOARD_ORIGIN: 'http://dash.test',
  ENCRYPTION_KEYS: '{"current":1,"keys":{"1":"sYQvmtnGce6fPQ2nN6wseForZYs9/H+bBWo/HQVbhb8="}}',
} as unknown as Env;
/** Real providers: a free claim must work here without any payment keys. */
const liveEnv = { ...env, DEV_MOCK_MODE: 'false' } as unknown as Env;

const PLAN_PAISE = 99_900;

beforeAll(async () => {
  let url: string;
  ({ url, client, drop } = await createTestDatabase());
  app = createApp({ openDb: () => pgOpenDb(url), hit: () => Promise.resolve({ allowed: true }) });
  await seed(client, 'help@test.in');
  await client.query('update platform_config set is_platform_live = true');
  const made = await createAdmin(drizzle(client, { schema }), 'p', { email: 'billing-admin@test.in', password: 'Correct-horse-battery-1' });
  adminId = made.id;
  adminCookie = `${COOKIE_NAME}=${await createSession(drizzle(client, { schema }), adminId, new Date())}`;
  await client.query('insert into platform_pricing (plan_paise, configured_by_admin_id) values ($1, $2)', [PLAN_PAISE, adminId]);
});
afterAll(() => drop());

async function send(method: string, path: string, body?: unknown, cookie = '', environment: Env = env) {
  const response = await app.request(
    path,
    { method, headers: { cookie, 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
    environment,
  );
  return {
    status: response.status,
    body: await response.json<Record<string, unknown>>(),
    cookie: response.headers.get('set-cookie')?.split(';')[0] ?? '',
  };
}

const webhook = async (orderId: string): Promise<number> =>
  (
    await app.request(
      '/v1/webhooks/razorpay',
      { method: 'POST', headers: { 'x-razorpay-signature': 'mock' }, body: JSON.stringify({ type: 'order.paid', orderId }) },
      env,
    )
  ).status;

let cafes = 0;
/** A new cafe, signed in, with no paid plan. */
async function newCafe(): Promise<{ slug: string; cookie: string }> {
  cafes += 1;
  const slug = `bill-${String(cafes)}`;
  const made = await send('POST', '/v1/owner/auth/register', {
    cafeName: `Cafe ${slug}`,
    slug,
    email: `${slug}@test.in`,
    password: 'long-enough-password',
  });
  expect(made.status).toBe(201);
  return { slug, cookie: made.cookie };
}

/** Today in India, read from the database clock: the machine clock may differ. */
async function dbDay(offsetDays = 0): Promise<string> {
  const res = await client.query<{ d: string }>(
    `select ((now() at time zone 'Asia/Kolkata')::date + $1::int)::text as d`,
    [offsetDays],
  );
  return one(res.rows).d;
}

async function monthAfter(day: string): Promise<string> {
  const res = await client.query<{ d: string }>(`select ($1::date + interval '1 month')::date::text as d`, [day]);
  return one(res.rows).d;
}

function one<T>(rows: T[]): T {
  const row = rows[0];
  if (row === undefined) throw new Error('expected a row');
  return row;
}

async function setPaidUntil(slug: string, day: string | null): Promise<void> {
  await client.query('update tenants set plan_paid_until = $1 where slug = $2', [day, slug]);
}

async function paidUntilOf(slug: string): Promise<string | null> {
  const res = await client.query<{ p: string | null }>('select plan_paid_until::text as p from tenants where slug = $1', [slug]);
  return one(res.rows).p;
}

async function makeCoupon(
  code: string,
  options: { percentOff?: number; maxUses?: number; startsOn?: string | null; expiresOn?: string; isActive?: boolean } = {},
): Promise<string> {
  const res = await client.query<{ id: string }>(
    `insert into coupons (code, percent_off, starts_on, expires_on, max_uses, is_active, created_by_admin_id)
     values ($1, $2, $3, $4, $5, $6, $7) returning id`,
    [
      code,
      options.percentOff ?? 100,
      options.startsOn ?? null,
      options.expiresOn ?? (await dbDay(365)),
      options.maxUses ?? 100,
      options.isActive ?? true,
      adminId,
    ],
  );
  return one(res.rows).id;
}

/** Record a use of the coupon by a cafe, as a paid free claim would. */
async function redeem(couponId: string, slug: string): Promise<void> {
  const order = await client.query<{ id: string }>(
    `insert into payment_orders (tenant_id, coupon_id, discount_paise, amount_paise, status, paid_at)
     select id, $1, 0, 0, 'PAID', now() from tenants where slug = $2 returning id`,
    [couponId, slug],
  );
  await client.query(
    `insert into coupon_redemptions (coupon_id, tenant_id, payment_order_id)
     select $1, id, $2 from tenants where slug = $3`,
    [couponId, one(order.rows).id, slug],
  );
}

async function countRows(sql: string, params: unknown[]): Promise<number> {
  return Number(one((await client.query<{ n: string }>(sql, params)).rows).n);
}

const redemptionsOf = (couponId: string) =>
  countRows('select count(*) as n from coupon_redemptions where coupon_id = $1', [couponId]);

describe('quote', () => {
  it('quotes the full price with no coupon, and a coupon in any case', async () => {
    const cafe = await newCafe();
    const plain = await send('POST', '/v1/owner/billing/quote', {}, cafe.cookie);
    expect(plain.status).toBe(200);
    expect(plain.body).toMatchObject({ planPaise: PLAN_PAISE, discountPaise: 0, finalPaise: PLAN_PAISE, couponCode: null, method: 'PAY' });

    await makeCoupon('SAVE50', { percentOff: 50 });
    const off = await send('POST', '/v1/owner/billing/quote', { couponCode: ' save50 ' }, cafe.cookie);
    expect(off.body).toMatchObject({ discountPaise: 49_950, finalPaise: 49_950, couponCode: 'SAVE50', method: 'PAY' });
  });

  it('refuses each unusable coupon with the same generic reply, so codes and use counts are not revealed', async () => {
    const cafe = await newCafe();
    const cases: [string, Parameters<typeof makeCoupon>[1], 'USED_UP' | 'SWITCHED_OFF' | 'NOT_STARTED' | 'EXPIRED'][] = [
      ['SOLDOUT', { maxUses: 1 }, 'USED_UP'],
      ['OFF', { isActive: false }, 'SWITCHED_OFF'],
      ['LATER', { startsOn: '2999-01-01', expiresOn: '3000-01-01' }, 'NOT_STARTED'],
      ['PAST', { expiresOn: '2000-01-01' }, 'EXPIRED'],
    ];
    for (const [code, options, reason] of cases) {
      const id = await makeCoupon(code, options);
      if (reason === 'USED_UP') await redeem(id, (await newCafe()).slug);
      const res = await send('POST', '/v1/owner/billing/quote', { couponCode: code }, cafe.cookie);
      expect(res.status, code).toBe(400);
      expect(res.body).toMatchObject({ code: 'VALIDATION_ERROR', message: COUPON_PROBLEM_TEXT.UNKNOWN });
      expect(COUPON_PROBLEM_TEXT[reason]).toBe(COUPON_PROBLEM_TEXT.UNKNOWN);
    }
    const unknown = await send('POST', '/v1/owner/billing/quote', { couponCode: 'NOPE' }, cafe.cookie);
    expect(unknown.body).toMatchObject({ code: 'VALIDATION_ERROR', message: COUPON_PROBLEM_TEXT.UNKNOWN });
  });

  it('refuses a coupon the cafe has already used, but not for another cafe', async () => {
    const id = await makeCoupon('ONCE', { percentOff: 10, maxUses: 5 });
    const first = await newCafe();
    const second = await newCafe();
    await redeem(id, first.slug);
    expect((await send('POST', '/v1/owner/billing/quote', { couponCode: 'ONCE' }, first.cookie)).body.message).toBe(
      COUPON_PROBLEM_TEXT.ALREADY_USED,
    );
    expect((await send('POST', '/v1/owner/billing/quote', { couponCode: 'ONCE' }, second.cookie)).status).toBe(200);
  });
});

describe('subscribe', () => {
  it('refuses a final price the cafe did not confirm, so it re-quotes', async () => {
    const cafe = await newCafe();
    const res = await send('POST', '/v1/owner/billing/subscribe', { expectedFinalPaise: 1 }, cafe.cookie);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('CONFLICT');
  });

  it('a free claim extends the plan once; a second claim within the next week is refused', async () => {
    await makeCoupon('FREEMONTH', { percentOff: 100, maxUses: 10 });
    const cafe = await newCafe();
    const today = await dbDay();
    const claim = { couponCode: 'FREEMONTH', expectedFinalPaise: 0 };

    const first = await send('POST', '/v1/owner/billing/subscribe', claim, cafe.cookie);
    expect(first.status).toBe(200);
    expect(first.body).toEqual({ kind: 'extended', paidUntil: await monthAfter(today) });
    expect(await paidUntilOf(cafe.slug)).toBe(await monthAfter(today));

    const second = await send('POST', '/v1/owner/billing/subscribe', claim, cafe.cookie);
    expect(second.status).toBe(400);
    expect(await paidUntilOf(cafe.slug)).toBe(await monthAfter(today));
    expect(await countRows(`select count(*) as n from payment_orders o join tenants t on t.id = o.tenant_id where t.slug = $1`, [cafe.slug])).toBe(1);
  });

  it('allows a free claim with 7 days left and refuses one with 8', async () => {
    await makeCoupon('LASTWEEK', { percentOff: 100, maxUses: 10 });
    const seven = await newCafe();
    const eight = await newCafe();
    await setPaidUntil(seven.slug, await dbDay(7));
    await setPaidUntil(eight.slug, await dbDay(8));

    const claim = { couponCode: 'LASTWEEK', expectedFinalPaise: 0 };
    const ok = await send('POST', '/v1/owner/billing/subscribe', claim, seven.cookie);
    expect(ok.status).toBe(200);
    expect(await paidUntilOf(seven.slug)).toBe(await monthAfter(await dbDay(7)));

    const refused = await send('POST', '/v1/owner/billing/subscribe', claim, eight.cookie);
    expect(refused.status).toBe(400);
    expect(await paidUntilOf(eight.slug)).toBe(await dbDay(8));
  });

  it('refuses a switched-off coupon at subscribe time', async () => {
    const id = await makeCoupon('GONE', { percentOff: 100, maxUses: 10, isActive: false });
    const cafe = await newCafe();
    const res = await send('POST', '/v1/owner/billing/subscribe', { couponCode: 'GONE', expectedFinalPaise: 0 }, cafe.cookie);
    expect(res.body.message).toBe(COUPON_PROBLEM_TEXT.SWITCHED_OFF);
    expect(await redemptionsOf(id)).toBe(0);
  });

  it('a free claim needs no payment keys, and a paid order without keys refuses and writes nothing', async () => {
    await makeCoupon('KEYLESS', { percentOff: 100, maxUses: 10 });
    const cafe = await newCafe();
    const free = await send('POST', '/v1/owner/billing/subscribe', { couponCode: 'KEYLESS', expectedFinalPaise: 0 }, cafe.cookie, liveEnv);
    expect(free.status).toBe(200);
    expect(free.body.kind).toBe('extended');

    const paid = await newCafe();
    const refused = await send('POST', '/v1/owner/billing/subscribe', { expectedFinalPaise: PLAN_PAISE }, paid.cookie, liveEnv);
    expect(refused.status).toBe(502);
    expect(refused.body.code).toBe('PAYMENT_UNAVAILABLE');
    expect(await countRows('select count(*) as n from payment_orders o join tenants t on t.id = o.tenant_id where t.slug = $1', [paid.slug])).toBe(0);
  });

  it('a paid order records the coupon, and the signed webhook extends the plan and records the use', async () => {
    const id = await makeCoupon('HALF', { percentOff: 50, maxUses: 10 });
    const cafe = await newCafe();
    const today = await dbDay();
    const res = await send('POST', '/v1/owner/billing/subscribe', { couponCode: 'HALF', expectedFinalPaise: 49_950 }, cafe.cookie);
    expect(res.status).toBe(200);
    const order = res.body.order as { checkout: string; orderId: string; amountPaise: number };
    expect(order).toMatchObject({ checkout: 'mock', amountPaise: 49_950 });

    const row = one((await client.query<{ coupon_id: string; discount_paise: number; amount_paise: number; status: string }>(
      'select coupon_id, discount_paise, amount_paise, status from payment_orders where provider_order_id = $1',
      [order.orderId],
    )).rows);
    expect(row).toMatchObject({ coupon_id: id, discount_paise: 49_950, amount_paise: 49_950, status: 'CREATED' });
    expect(await redemptionsOf(id)).toBe(0);

    expect(await webhook(order.orderId)).toBe(200);
    expect(await paidUntilOf(cafe.slug)).toBe(await monthAfter(today));
    expect(await redemptionsOf(id)).toBe(1);
  });

  it('reuses the open order for the same coupon and amount instead of making another', async () => {
    await makeCoupon('TWICE', { percentOff: 50, maxUses: 10 });
    const cafe = await newCafe();
    const body = { couponCode: 'TWICE', expectedFinalPaise: 49_950 };
    const first = await send('POST', '/v1/owner/billing/subscribe', body, cafe.cookie);
    const second = await send('POST', '/v1/owner/billing/subscribe', body, cafe.cookie);
    expect((first.body.order as { orderId: string }).orderId).toBe((second.body.order as { orderId: string }).orderId);
    expect(await countRows('select count(*) as n from payment_orders o join tenants t on t.id = o.tenant_id where t.slug = $1', [cafe.slug])).toBe(1);
  });

  it('a double click in parallel gets the same provider order id, never a missing one', async () => {
    const cafe = await newCafe();
    const body = { expectedFinalPaise: PLAN_PAISE };
    const results = await Promise.all([
      send('POST', '/v1/owner/billing/subscribe', body, cafe.cookie),
      send('POST', '/v1/owner/billing/subscribe', body, cafe.cookie),
    ]);
    expect(results.map((r) => r.status)).toEqual([200, 200]);
    const ids = results.map((r) => (r.body.order as { orderId: string }).orderId);
    expect(typeof ids[0]).toBe('string');
    expect(ids[1]).toBe(ids[0]);
    expect(await countRows('select count(*) as n from payment_orders o join tenants t on t.id = o.tenant_id where t.slug = $1', [cafe.slug])).toBe(1);
  });

  it('a failed provider call leaves no order and holds no coupon use', async () => {
    const id = await makeCoupon('NOHOLD', { percentOff: 50, maxUses: 1 });
    const failing = await newCafe();
    const other = await newCafe();
    razorpay.failNext = true;
    const res = await send('POST', '/v1/owner/billing/subscribe', { couponCode: 'NOHOLD', expectedFinalPaise: 49_950 }, failing.cookie);
    expect(res.status).toBe(502);
    expect(res.body.code).toBe('PAYMENT_UNAVAILABLE');
    expect(await countRows('select count(*) as n from payment_orders o join tenants t on t.id = o.tenant_id where t.slug = $1', [failing.slug])).toBe(0);
    expect((await send('POST', '/v1/owner/billing/quote', { couponCode: 'NOHOLD' }, other.cookie)).status).toBe(200);
    expect(await redemptionsOf(id)).toBe(0);
  });

  it('an open coupon order holds its use with no time limit: another cafe gets USED_UP even 31 minutes later', async () => {
    const id = await makeCoupon('AGED', { percentOff: 50, maxUses: 1 });
    const first = await newCafe();
    const second = await newCafe();
    const body = { couponCode: 'AGED', expectedFinalPaise: 49_950 };
    const order = (await send('POST', '/v1/owner/billing/subscribe', body, first.cookie)).body.order as { orderId: string };
    await client.query(`update payment_orders set created_at = now() - interval '31 minutes' where provider_order_id = $1`, [order.orderId]);

    const refused = await send('POST', '/v1/owner/billing/subscribe', body, second.cookie);
    expect(refused.status).toBe(400);
    expect(refused.body.message).toBe(COUPON_PROBLEM_TEXT.USED_UP);
    expect(await redemptionsOf(id)).toBe(0);
  });

  it('the same cafe reuses its open coupon order, which keeps the use for it alone', async () => {
    await makeCoupon('RENEW', { percentOff: 50, maxUses: 1 });
    const first = await newCafe();
    const third = await newCafe();
    const body = { couponCode: 'RENEW', expectedFinalPaise: 49_950 };
    const order = (await send('POST', '/v1/owner/billing/subscribe', body, first.cookie)).body.order as { orderId: string };
    const again = await send('POST', '/v1/owner/billing/subscribe', body, first.cookie);
    expect((again.body.order as { orderId: string }).orderId).toBe(order.orderId);
    const quote = await send('POST', '/v1/owner/billing/quote', { couponCode: 'RENEW' }, third.cookie);
    expect(quote.body.message).toBe(COUPON_PROBLEM_TEXT.USED_UP);
  });

  it('an open coupon order still holds the use when the cafe orders without the coupon', async () => {
    await makeCoupon('KEEPHOLD', { percentOff: 50, maxUses: 1 });
    const cafe = await newCafe();
    const other = await newCafe();
    await send('POST', '/v1/owner/billing/subscribe', { couponCode: 'KEEPHOLD', expectedFinalPaise: 49_950 }, cafe.cookie);

    const plain = await send('POST', '/v1/owner/billing/subscribe', { expectedFinalPaise: PLAN_PAISE }, cafe.cookie);
    expect(plain.status).toBe(200);
    expect(plain.body.order).toMatchObject({ amountPaise: PLAN_PAISE });
    expect((await send('POST', '/v1/owner/billing/quote', { couponCode: 'KEEPHOLD' }, other.cookie)).body.message).toBe(
      COUPON_PROBLEM_TEXT.USED_UP,
    );
  });

  it('a cafe holds one unpaid coupon order: a second at a new price is refused, and the limit still holds for the others', async () => {
    try {
      const id = await makeCoupon('REPRICED', { percentOff: 50, maxUses: 2 });
      const cafe = await newCafe();
      const other = await newCafe();
      const third = await newCafe();
      const first = (await send('POST', '/v1/owner/billing/subscribe', { couponCode: 'REPRICED', expectedFinalPaise: 49_950 }, cafe.cookie)).body
        .order as { orderId: string };
      await client.query('insert into platform_pricing (plan_paise, configured_by_admin_id) values (50000, $1)', [adminId]);

      const second = await send('POST', '/v1/owner/billing/subscribe', { couponCode: 'REPRICED', expectedFinalPaise: 25_000 }, cafe.cookie);
      expect(second.status).toBe(400);
      expect(second.body.message).toBe(COUPON_PROBLEM_TEXT.OPEN_ORDER);
      expect(await countRows(`select count(*)::int as n from payment_orders o join tenants t on t.id = o.tenant_id where t.slug = $1`, [cafe.slug])).toBe(1);

      const otherOrder = (await send('POST', '/v1/owner/billing/subscribe', { couponCode: 'REPRICED', expectedFinalPaise: 25_000 }, other.cookie)).body
        .order as { orderId: string };
      expect((await send('POST', '/v1/owner/billing/quote', { couponCode: 'REPRICED' }, third.cookie)).body.message).toBe(COUPON_PROBLEM_TEXT.USED_UP);

      expect(await webhook(otherOrder.orderId)).toBe(200);
      expect(await webhook(first.orderId)).toBe(200);
      expect(await redemptionsOf(id)).toBe(2);
    } finally {
      // Put the usual price back as the newest version for the tests that follow.
      await client.query('insert into platform_pricing (plan_paise, configured_by_admin_id) values ($1, $2)', [PLAN_PAISE, adminId]);
    }
  });

  it('a webhook replayed in parallel extends the plan once and records one use', async () => {
    const id = await makeCoupon('REPLAY', { percentOff: 50, maxUses: 10 });
    const cafe = await newCafe();
    const today = await dbDay();
    const res = await send('POST', '/v1/owner/billing/subscribe', { couponCode: 'REPLAY', expectedFinalPaise: 49_950 }, cafe.cookie);
    const orderId = (res.body.order as { orderId: string }).orderId;

    expect(await Promise.all([webhook(orderId), webhook(orderId), webhook(orderId)])).toEqual([200, 200, 200]);
    expect(await paidUntilOf(cafe.slug)).toBe(await monthAfter(today));
    expect(await redemptionsOf(id)).toBe(1);
  });

  it('a price change after the order was created does not break the webhook', async () => {
    const cafe = await newCafe();
    const today = await dbDay();
    const res = await send('POST', '/v1/owner/billing/subscribe', { expectedFinalPaise: PLAN_PAISE }, cafe.cookie);
    const orderId = (res.body.order as { orderId: string }).orderId;
    await client.query('insert into platform_pricing (plan_paise, configured_by_admin_id) values (50000, $1)', [adminId]);

    expect(await webhook(orderId)).toBe(200);
    expect(await paidUntilOf(cafe.slug)).toBe(await monthAfter(today));
    expect(
      await countRows(
        `select count(*) as n from payment_orders where provider_order_id = $1 and status = 'PAID' and amount_paise = $2`,
        [orderId, PLAN_PAISE],
      ),
    ).toBe(1);
    // Put the usual price back as the newest version for the tests that follow.
    await client.query('insert into platform_pricing (plan_paise, configured_by_admin_id) values ($1, $2)', [PLAN_PAISE, adminId]);
  });

  it('a webhook after the coupon was switched off or expired still extends the plan', async () => {
    const id = await makeCoupon('LATEOFF', { percentOff: 50, maxUses: 10 });
    const cafe = await newCafe();
    const today = await dbDay();
    const res = await send('POST', '/v1/owner/billing/subscribe', { couponCode: 'LATEOFF', expectedFinalPaise: 49_950 }, cafe.cookie);
    await client.query('update coupons set is_active = false, expires_on = $2 where id = $1', [id, '2000-01-01']);

    expect(await webhook((res.body.order as { orderId: string }).orderId)).toBe(200);
    expect(await paidUntilOf(cafe.slug)).toBe(await monthAfter(today));
    expect(await redemptionsOf(id)).toBe(1);
  });

  it('a late payment never takes the coupon past its limit: the other cafe is refused while the order is open', async () => {
    const id = await makeCoupon('LIMITED', { percentOff: 50, maxUses: 1 });
    const early = await newCafe();
    const late = await newCafe();
    const today = await dbDay();
    const earlyOrder = (
      await send('POST', '/v1/owner/billing/subscribe', { couponCode: 'LIMITED', expectedFinalPaise: 49_950 }, early.cookie)
    ).body.order as { orderId: string };
    await client.query(`update payment_orders set created_at = now() - interval '31 minutes' where provider_order_id = $1`, [earlyOrder.orderId]);
    const refused = await send('POST', '/v1/owner/billing/subscribe', { couponCode: 'LIMITED', expectedFinalPaise: 49_950 }, late.cookie);
    expect(refused.body.message).toBe(COUPON_PROBLEM_TEXT.USED_UP);

    expect(await webhook(earlyOrder.orderId)).toBe(200);
    expect(await redemptionsOf(id)).toBe(1);
    expect(await paidUntilOf(early.slug)).toBe(await monthAfter(today));
  });
});

describe('verify', () => {
  async function openOrder(cookie: string): Promise<string> {
    const res = await send('POST', '/v1/owner/billing/subscribe', { expectedFinalPaise: PLAN_PAISE }, cookie);
    return (res.body.order as { orderId: string }).orderId;
  }
  const verify = (orderId: string, cookie: string, signature = 'mock') =>
    send('POST', '/v1/owner/billing/verify', { orderId, paymentId: 'pay_1', signature }, cookie);

  it('a good signature on a paid order extends the plan once, even beside the webhook', async () => {
    const cafe = await newCafe();
    const today = await dbDay();
    const orderId = await openOrder(cafe.cookie);
    const [checked, delivered] = await Promise.all([verify(orderId, cafe.cookie), webhook(orderId)]);
    expect([checked.status, checked.body.status, delivered]).toEqual([200, 'paid', 200]);
    expect((await verify(orderId, cafe.cookie)).body.status).toBe('paid');
    expect(await paidUntilOf(cafe.slug)).toBe(await monthAfter(today));
  });

  it('refuses a bad signature with 400 and another cafe’s order with 404, changing nothing', async () => {
    const cafe = await newCafe();
    const other = await newCafe();
    const orderId = await openOrder(cafe.cookie);
    expect((await verify(orderId, cafe.cookie, 'forged')).status).toBe(400);
    expect((await verify(orderId, other.cookie)).status).toBe(404);
    expect(await paidUntilOf(cafe.slug)).toBeNull();
    expect(await paidUntilOf(other.slug)).toBeNull();
  });

  it('a payment that is not captured yet stays pending until the webhook arrives', async () => {
    const cafe = await newCafe();
    const orderId = await openOrder(cafe.cookie);
    razorpay.unpaid = true;
    try {
      expect((await verify(orderId, cafe.cookie)).body.status).toBe('pending');
    } finally {
      razorpay.unpaid = false;
    }
    expect(await paidUntilOf(cafe.slug)).toBeNull();
    expect(await webhook(orderId)).toBe(200);
    expect(await paidUntilOf(cafe.slug)).not.toBeNull();
  });
});

describe('races on a coupon', () => {
  it('two cafes paying for the last use: exactly one order is taken', async () => {
    await makeCoupon('LASTPAY', { percentOff: 50, maxUses: 1 });
    const [a, b] = await Promise.all([newCafe(), newCafe()]);
    const body = { couponCode: 'LASTPAY', expectedFinalPaise: 49_950 };
    const results = await Promise.all([
      send('POST', '/v1/owner/billing/subscribe', body, a.cookie),
      send('POST', '/v1/owner/billing/subscribe', body, b.cookie),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
    expect(results.find((r) => r.status === 400)?.body.message).toBe(COUPON_PROBLEM_TEXT.USED_UP);
  });

  it('two cafes claiming the last free use: exactly one is extended', async () => {
    const id = await makeCoupon('LASTFREE', { percentOff: 100, maxUses: 1 });
    const [a, b] = await Promise.all([newCafe(), newCafe()]);
    const body = { couponCode: 'LASTFREE', expectedFinalPaise: 0 };
    const results = await Promise.all([
      send('POST', '/v1/owner/billing/subscribe', body, a.cookie),
      send('POST', '/v1/owner/billing/subscribe', body, b.cookie),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
    expect(await redemptionsOf(id)).toBe(1);
  });

  it('the same cafe racing itself gets one use and one extension', async () => {
    const id = await makeCoupon('SELFRACE', { percentOff: 100, maxUses: 5 });
    const cafe = await newCafe();
    const today = await dbDay();
    const body = { couponCode: 'SELFRACE', expectedFinalPaise: 0 };
    const results = await Promise.all([
      send('POST', '/v1/owner/billing/subscribe', body, cafe.cookie),
      send('POST', '/v1/owner/billing/subscribe', body, cafe.cookie),
    ]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 400]);
    expect(await redemptionsOf(id)).toBe(1);
    expect(await paidUntilOf(cafe.slug)).toBe(await monthAfter(today));
  });
});

describe('the admin list shows uses', () => {
  it('counts the cafes that have used a coupon', async () => {
    const id = await makeCoupon('COUNTED', { percentOff: 100, maxUses: 5 });
    const cafe = await newCafe();
    expect((await send('POST', '/v1/owner/billing/subscribe', { couponCode: 'COUNTED', expectedFinalPaise: 0 }, cafe.cookie)).status).toBe(200);
    const list = await send('GET', '/v1/admin/coupons', undefined, adminCookie);
    const row = (list.body.coupons as { id: string; usedCount: number; reservedCount: number }[]).find((c) => c.id === id);
    expect(row).toMatchObject({ usedCount: 1, reservedCount: 0 });
  });

  it('shows the open orders that hold a use as reserved, apart from the used count', async () => {
    const id = await makeCoupon('HELD', { percentOff: 50, maxUses: 5 });
    const cafe = await newCafe();
    await send('POST', '/v1/owner/billing/subscribe', { couponCode: 'HELD', expectedFinalPaise: 49_950 }, cafe.cookie);
    const list = await send('GET', '/v1/admin/coupons', undefined, adminCookie);
    const row = (list.body.coupons as { id: string; usedCount: number; reservedCount: number }[]).find((c) => c.id === id);
    expect(row).toMatchObject({ usedCount: 0, reservedCount: 1 });
  });
});
