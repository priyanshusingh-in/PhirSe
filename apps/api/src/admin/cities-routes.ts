import { cityPatchSchema, createCityRequestSchema, type AdminCity } from '@phirse/shared';
import { and, asc, count, eq, ne, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import type { Conn } from '../db/client';
import { cities, tenants } from '../db/schema';
import type { AppDeps, Env } from '../env';
import { AppError } from '../errors';
import { body } from '../http';
import { writeAudit } from './audit.ts';
import { requireAdmin, type AdminSession } from './auth.ts';

async function listCities(db: Conn): Promise<AdminCity[]> {
  return db
    .select({ id: cities.id, name: cities.name, isActive: cities.isActive, cafes: count(tenants.id) })
    .from(cities)
    .leftJoin(tenants, eq(tenants.cityId, cities.id))
    .groupBy(cities.id)
    .orderBy(asc(cities.name));
}

/** Two spellings that differ only in capitals would split the directory's city filter. */
async function refuseTakenName(db: Conn, name: string, exceptId?: string): Promise<void> {
  const same = sql`lower(${cities.name}) = lower(${name})`;
  const [taken] = await db
    .select({ id: cities.id })
    .from(cities)
    .where(exceptId === undefined ? same : and(same, ne(cities.id, exceptId)))
    .limit(1);
  if (taken) throw new AppError('CONFLICT', 'That city is already in the list');
}

/** Super-Admin city list: add, rename and turn off. A city is never deleted, because cafes point at it. */
export function citiesRoutes(deps: AppDeps) {
  const app = new Hono<{ Bindings: Env; Variables: { admin: AdminSession } }>();

  app.get('/cities', requireAdmin(deps), async (c) => c.json({ cities: await deps.openDb(c.env)(listCities) }));

  app.post('/cities', requireAdmin(deps), async (c) => {
    const { name } = await body(c, createCityRequestSchema);
    const adminId = c.get('admin').id;
    const list = await deps.openDb(c.env)((db) =>
      db.transaction(async (tx) => {
        await refuseTakenName(tx, name);
        const [city] = await tx.insert(cities).values({ name }).returning({ id: cities.id });
        if (!city) throw new Error('city not created');
        await writeAudit(tx, adminId, 'CITY_ADDED', { targetId: city.id, payload: { name } });
        return listCities(tx);
      }),
    );
    return c.json({ cities: list }, 201);
  });

  app.patch('/cities/:id', requireAdmin(deps), async (c) => {
    const id = c.req.param('id');
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new AppError('NOT_FOUND', 'City not found');
    const patch = await body(c, cityPatchSchema);
    const adminId = c.get('admin').id;
    const list = await deps.openDb(c.env)((db) =>
      db.transaction(async (tx) => {
        if (patch.name !== undefined) await refuseTakenName(tx, patch.name, id);
        const set: Partial<typeof cities.$inferInsert> = {};
        if (patch.name !== undefined) set.name = patch.name;
        if (patch.isActive !== undefined) set.isActive = patch.isActive;
        const [city] = await tx.update(cities).set(set).where(eq(cities.id, id)).returning({ id: cities.id });
        if (!city) throw new AppError('NOT_FOUND', 'City not found');
        await writeAudit(tx, adminId, 'CITY_UPDATED', { targetId: id, payload: patch });
        return listCities(tx);
      }),
    );
    return c.json({ cities: list });
  });

  return app;
}
