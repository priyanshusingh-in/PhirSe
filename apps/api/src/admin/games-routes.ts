import { createGameRequestSchema, gameIdSchema, gamePatchSchema } from '@phirse/shared';
import { Hono, type Context } from 'hono';
import type { AppDeps, Env } from '../env';
import { AppError } from '../errors';
import { requireAdmin, type AdminSession } from './auth.ts';
import { createGame, listGames, updateGame } from './games.ts';

type AdminContext = Context<{ Bindings: Env; Variables: { admin: AdminSession } }>;

type BodySchema<T> = {
  safeParse(input: unknown): { success: true; data: T } | { success: false };
};

/** Parse the JSON body; a body that is not JSON parses as `undefined` and fails validation. */
async function jsonBody<T>(c: AdminContext, schema: BodySchema<T>): Promise<T> {
  let body: unknown;
  try {
    body = await c.req.json<unknown>();
  } catch {
    body = undefined;
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new AppError('VALIDATION_ERROR', 'Request body is invalid');
  return parsed.data;
}

/** Super-Admin game catalog (API-11): list, register and version games. There is no delete route. */
export function gamesRoutes(deps: AppDeps) {
  const app = new Hono<{ Bindings: Env; Variables: { admin: AdminSession } }>();

  app.get('/games', requireAdmin(deps), async (c) => {
    const games = await deps.openDb(c.env)(listGames);
    return c.json({ games });
  });

  app.post('/games', requireAdmin(deps), async (c) => {
    const input = await jsonBody(c, createGameRequestSchema);
    const admin = c.get('admin');
    const game = await deps.openDb(c.env)((db) => createGame(db, admin.id, input));
    return c.json(game, 201);
  });

  app.patch('/games/:id', requireAdmin(deps), async (c) => {
    const id = c.req.param('id');
    if (!gameIdSchema.safeParse(id).success) throw new AppError('NOT_FOUND', 'Game not found');
    const patch = await jsonBody(c, gamePatchSchema);
    const admin = c.get('admin');
    const game = await deps.openDb(c.env)((db) => updateGame(db, admin.id, id, patch));
    return c.json(game);
  });

  return app;
}
