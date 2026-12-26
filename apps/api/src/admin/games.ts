import type { CreateGameRequest, Game, GamePatch } from '@phirse/shared';
import { asc, eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { games } from '../db/schema';
import { AppError } from '../errors';
import { writeAudit } from './audit.ts';

const UNIQUE_VIOLATION = '23505';

type GameRow = typeof games.$inferSelect;

function toGame(row: GameRow): Game {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    isActive: row.isActive,
    defaultConfig: row.defaultConfigJson as Record<string, unknown>,
    version: row.version,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Drizzle wraps driver errors; walk the cause chain so a Postgres error is still recognised. */
function isUniqueViolation(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current !== null && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    if ((current as { code?: unknown }).code === UNIQUE_VIOLATION) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/**
 * Key-order-independent deep equality for JSON values: object keys compare by name,
 * array order matters, and `1` is not `'1'`. `null` values are real values, so
 * `{ a: null }` does not equal `{}`.
 */
export function jsonDeepEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== typeof b) return false;
  if (a === null || b === null) return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    if (a.length !== b.length) return false;
    return a.every((item, index) => jsonDeepEqual(item, b[index]));
  }
  if (typeof a === 'object' && typeof b === 'object') {
    const aRecord = a as Record<string, unknown>;
    const bRecord = b as Record<string, unknown>;
    const aKeys = Object.keys(aRecord);
    if (aKeys.length !== Object.keys(bRecord).length) return false;
    return aKeys.every(
      (key) => Object.prototype.hasOwnProperty.call(bRecord, key) && jsonDeepEqual(aRecord[key], bRecord[key]),
    );
  }
  return false;
}

/** All games, oldest first (`created_at` ascending, then `id` ascending). */
export async function listGames(db: Db): Promise<Game[]> {
  const rows = await db.select().from(games).orderBy(asc(games.createdAt), asc(games.id));
  return rows.map(toGame);
}

/**
 * Register a game, inactive at version 1, and audit it in one transaction.
 * No pre-check: a duplicate id surfaces as the Postgres unique violation.
 */
export async function createGame(db: Db, adminId: string, input: CreateGameRequest): Promise<Game> {
  try {
    return await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(games)
        .values({
          id: input.id,
          name: input.name,
          description: input.description ?? '',
          isActive: false,
          defaultConfigJson: input.defaultConfig ?? {},
          version: 1,
        })
        .returning();
      const row = inserted[0];
      if (!row) throw new AppError('INTERNAL_ERROR', 'Something went wrong');
      await writeAudit(tx, adminId, 'GAME_CREATED', { targetId: row.id, payload: { name: row.name } });
      return toGame(row);
    });
  } catch (error) {
    if (isUniqueViolation(error)) throw new AppError('CONFLICT', 'A game with this id already exists');
    throw error;
  }
}

/**
 * Change a game in one transaction under a row lock. `version` rises by one only
 * when `defaultConfig` actually changes; a patch that changes nothing writes
 * nothing (no audit row). The configuration itself is never written to the audit log.
 */
export async function updateGame(db: Db, adminId: string, id: string, patch: GamePatch): Promise<Game> {
  return db.transaction(async (tx) => {
    const locked = await tx.select().from(games).where(eq(games.id, id)).for('update').limit(1);
    const current = locked[0];
    if (!current) throw new AppError('NOT_FOUND', 'Game not found');

    const changes: Record<string, { from: unknown; to: unknown }> = {};
    const set: Partial<{
      name: string;
      description: string;
      isActive: boolean;
      defaultConfigJson: Record<string, unknown>;
      version: number;
    }> = {};

    if (patch.name !== undefined && patch.name !== current.name) {
      changes.name = { from: current.name, to: patch.name };
      set.name = patch.name;
    }
    if (patch.description !== undefined && patch.description !== current.description) {
      changes.description = { from: current.description, to: patch.description };
      set.description = patch.description;
    }
    if (patch.isActive !== undefined && patch.isActive !== current.isActive) {
      changes.isActive = { from: current.isActive, to: patch.isActive };
      set.isActive = patch.isActive;
    }
    if (patch.defaultConfig !== undefined && !jsonDeepEqual(current.defaultConfigJson, patch.defaultConfig)) {
      changes.version = { from: current.version, to: current.version + 1 };
      set.defaultConfigJson = patch.defaultConfig;
      set.version = current.version + 1;
    }

    if (Object.keys(changes).length === 0) return toGame(current);

    const updated = await tx.update(games).set(set).where(eq(games.id, id)).returning();
    const row = updated[0];
    if (!row) throw new AppError('NOT_FOUND', 'Game not found');

    await writeAudit(tx, adminId, 'GAME_UPDATED', { targetId: id, payload: { changes } });
    return toGame(row);
  });
}
