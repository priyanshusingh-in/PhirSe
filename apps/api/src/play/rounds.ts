import {
  DEFAULT_DAILY_REWARD_LIMIT,
  DEFAULT_PLAYS_PER_PLAYER,
  DEFAULT_VOUCHER_VALID_DAYS,
  DEFAULT_WINS_PER_PLAYER,
  GAME_RULES,
  VOUCHER_CODE_ALPHABET,
  VOUCHER_CODE_LENGTH,
  type PlayableGame,
  type RoundResult,
  type StartSessionResponse,
} from '@phirse/shared';
import { and, count, eq, gte, max, sql } from 'drizzle-orm';
import type { Tenant } from '../cafe';
import type { Conn, Db } from '../db/client';
import { gameSessions, games, tenantGames, tenantPlayers, vouchers } from '../db/schema';
import { AppError } from '../errors';
import { endOfIndiaDay, startOfIndiaDay } from '../time';
import { toVoucher } from './vouchers';

const SESSION_LIFETIME_MS = 30 * 60 * 1000;

async function enabledGame(db: Conn, tenantId: string, gameId: string) {
  const [row] = await db
    .select({ own: tenantGames })
    .from(tenantGames)
    .innerJoin(games, eq(games.id, tenantGames.gameId))
    .where(
      and(
        eq(tenantGames.tenantId, tenantId),
        eq(tenantGames.gameId, gameId),
        eq(tenantGames.isEnabled, true),
        eq(games.isActive, true),
      ),
    );
  if (!row || !GAME_RULES[gameId]) throw new AppError('CAFE_UNAVAILABLE', 'This game is not available here');
  return row.own;
}

/** Why a round of this game would be refused now, so the screen can say so before the player taps Play. */
export async function gameStatus(
  db: Conn,
  tenantId: string,
  game: {
    id: string;
    dailyRedemptionLimit: number | null;
    maxWinsPerPlayerPerDay: number | null;
    maxPlaysPerPlayerPerDay: number | null;
  },
  playerId: string | null,
  now: Date,
): Promise<PlayableGame['status']> {
  // With nobody signed in, no player's wins can match.
  const player = playerId ?? '00000000-0000-0000-0000-000000000000';
  const wins = await winsToday(db, tenantId, game.id, player, now);
  if (wins.own >= (game.maxWinsPerPlayerPerDay ?? DEFAULT_WINS_PER_PLAYER)) return 'WON_TODAY';
  if (await outOfTries(db, tenantId, game, player, now)) return 'PLAYED_TODAY';
  return wins.all >= (game.dailyRedemptionLimit ?? DEFAULT_DAILY_REWARD_LIMIT) ? 'GONE_TODAY' : 'OPEN';
}

/** A try is a round started today, finished or not, so leaving a bad round does not give it back. */
async function outOfTries(
  db: Conn,
  tenantId: string,
  game: { id: string; maxPlaysPerPlayerPerDay: number | null },
  playerId: string,
  now: Date,
): Promise<boolean> {
  const [row] = await db
    .select({ n: count() })
    .from(gameSessions)
    .where(
      and(
        eq(gameSessions.tenantId, tenantId),
        eq(gameSessions.gameId, game.id),
        eq(gameSessions.playerId, playerId),
        gte(gameSessions.startedAt, startOfIndiaDay(now)),
      ),
    );
  return (row?.n ?? 0) >= (game.maxPlaysPerPlayerPerDay ?? DEFAULT_PLAYS_PER_PLAYER);
}

/** Rewards of this game given today, to everyone and to this player. */
async function winsToday(db: Conn, tenantId: string, gameId: string, playerId: string, now: Date) {
  const where = and(
    eq(vouchers.tenantId, tenantId),
    eq(vouchers.gameId, gameId),
    gte(vouchers.createdAt, startOfIndiaDay(now)),
  );
  const [all] = await db.select({ n: count() }).from(vouchers).where(where);
  const [own] = await db
    .select({ n: count() })
    .from(vouchers)
    .where(and(where, eq(vouchers.playerId, playerId)));
  return { all: all?.n ?? 0, own: own?.n ?? 0 };
}

async function highScoreToday(db: Conn, tenantId: string, now: Date): Promise<number | null> {
  const [row] = await db
    .select({ score: max(gameSessions.score) })
    .from(gameSessions)
    .where(
      and(
        eq(gameSessions.tenantId, tenantId),
        eq(gameSessions.status, 'COMPLETED'),
        gte(gameSessions.startedAt, startOfIndiaDay(now)),
      ),
    );
  return row?.score ?? null;
}

export async function startRound(db: Db, cafe: Tenant, playerId: string, gameId: string): Promise<StartSessionResponse> {
  const [consent] = await db
    .select()
    .from(tenantPlayers)
    .where(and(eq(tenantPlayers.tenantId, cafe.id), eq(tenantPlayers.playerId, playerId)));
  if (!consent) throw new AppError('CONSENT_REQUIRED', 'Accept the terms of this cafe first');
  const game = await enabledGame(db, cafe.id, gameId);
  const now = new Date();
  const wins = await winsToday(db, cafe.id, gameId, playerId, now);
  if (wins.own >= (game.maxWinsPerPlayerPerDay ?? DEFAULT_WINS_PER_PLAYER)) {
    throw new AppError('WIN_LIMIT_REACHED', 'You have won today. Come back tomorrow.');
  }
  if (wins.all >= (game.dailyRedemptionLimit ?? DEFAULT_DAILY_REWARD_LIMIT)) {
    throw new AppError('REWARDS_EXHAUSTED', "Today's rewards are gone. Come back tomorrow.");
  }
  const seed = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => b.toString(16).padStart(2, '0')).join('');
  const [session] = await db.transaction(async (tx) => {
    // Locking the player's row at this cafe stops two taps at once from both using the last try.
    await tx.execute(sql`select 1 from tenant_players where tenant_id = ${cafe.id} and player_id = ${playerId} for update`);
    if (await outOfTries(tx, cafe.id, { id: gameId, maxPlaysPerPlayerPerDay: game.maxPlaysPerPlayerPerDay }, playerId, now)) {
      throw new AppError('PLAY_LIMIT_REACHED', 'No tries left today. Come back tomorrow.');
    }
    return tx
      .insert(gameSessions)
      .values({ tenantId: cafe.id, playerId, gameId, difficultySeed: seed, startedAt: now })
      .returning({ id: gameSessions.id });
  });
  if (!session) throw new Error('session not created');
  // The token is the random session id; it only works together with its player's cookie.
  return { sessionToken: session.id, seed, config: game.configJson as Record<string, unknown> };
}

async function issueVoucher(db: Conn, values: Omit<typeof vouchers.$inferInsert, 'code'>) {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const code = Array.from(
      crypto.getRandomValues(new Uint32Array(VOUCHER_CODE_LENGTH)),
      (n) => VOUCHER_CODE_ALPHABET[n % VOUCHER_CODE_ALPHABET.length],
    ).join('');
    const [row] = await db.insert(vouchers).values({ ...values, code }).onConflictDoNothing({ target: vouchers.code }).returning();
    if (row) return row;
  }
  throw new Error('no free voucher code');
}

/** The answer for a finished session, also used when the phone sends the same round again. */
async function resultOf(db: Conn, cafe: Tenant, sessionId: string, nearMiss: boolean, now: Date): Promise<RoundResult> {
  const [session] = await db.select().from(gameSessions).where(eq(gameSessions.id, sessionId));
  const score = session?.score ?? 0;
  const high = (await highScoreToday(db, cafe.id, now)) ?? score;
  const [voucher] = await db.select().from(vouchers).where(eq(vouchers.sessionId, sessionId));
  if (voucher) return { outcome: 'WIN', score, highScoreToday: high, voucher: toVoucher(voucher, cafe) };
  if (session?.won) return { outcome: 'SOLD_OUT', score, highScoreToday: high };
  const [game] = await db
    .select({ text: tenantGames.consolationText, maxPlaysPerPlayerPerDay: tenantGames.maxPlaysPerPlayerPerDay })
    .from(tenantGames)
    .where(and(eq(tenantGames.tenantId, cafe.id), eq(tenantGames.gameId, session?.gameId ?? '')));
  const canRetry = !(await outOfTries(
    db,
    cafe.id,
    { id: session?.gameId ?? '', maxPlaysPerPlayerPerDay: game?.maxPlaysPerPlayerPerDay ?? null },
    session?.playerId ?? '00000000-0000-0000-0000-000000000000',
    now,
  ));
  return { outcome: 'LOSS', score, highScoreToday: high, nearMiss, canRetry, consolationText: game?.text ?? null };
}

export async function completeRound(
  db: Db,
  cafeOf: (tenantId: string) => Promise<Tenant>,
  playerId: string,
  sessionId: string,
  telemetry: unknown,
): Promise<RoundResult> {
  const invalid = new AppError('SESSION_INVALID', 'This round cannot be counted. Play again.');
  if (!/^[0-9a-f-]{36}$/.test(sessionId)) throw invalid;
  const [session] = await db
    .select()
    .from(gameSessions)
    .where(and(eq(gameSessions.id, sessionId), eq(gameSessions.playerId, playerId)));
  if (!session) throw invalid;
  const cafe = await cafeOf(session.tenantId);
  const now = new Date();
  if (session.status === 'COMPLETED') return resultOf(db, cafe, session.id, false, now);
  // Suspended or unverified since the round began: nothing more is given out.
  if (cafe.status !== 'ACTIVE' || cafe.emailVerifiedAt === null) {
    throw new AppError('CAFE_UNAVAILABLE', 'This cafe is not taking players right now');
  }
  const elapsedMs = now.getTime() - session.startedAt.getTime();
  const rules = GAME_RULES[session.gameId];
  if (session.status !== 'ACTIVE' || elapsedMs > SESSION_LIFETIME_MS || !rules) throw invalid;
  const game = await enabledGame(db, cafe.id, session.gameId);
  const judged = rules.judge({ seed: session.difficultySeed, config: game.configJson, telemetry, elapsedMs });

  if (judged.kind === 'cheat') {
    await db
      .update(gameSessions)
      .set({ status: 'REJECTED_CHEAT', completedAt: now, telemetryJson: { reason: judged.reason } })
      .where(and(eq(gameSessions.id, session.id), eq(gameSessions.status, 'ACTIVE')));
    throw invalid;
  }

  await db.transaction(async (tx) => {
    // Locking the cafe's game row makes the daily caps hold when several people win at once.
    const locked = await tx.execute(
      sql`select 1 from tenant_games where tenant_id = ${cafe.id} and game_id = ${session.gameId} for update`,
    );
    if (locked.rows.length === 0) throw invalid;
    const [closed] = await tx
      .update(gameSessions)
      .set({ status: 'COMPLETED', score: judged.score, won: judged.won, telemetryJson: telemetry, completedAt: now })
      .where(and(eq(gameSessions.id, session.id), eq(gameSessions.status, 'ACTIVE')))
      .returning({ id: gameSessions.id });
    if (!closed) return;

    let won = false;
    if (judged.won) {
      const wins = await winsToday(tx, cafe.id, session.gameId, playerId, now);
      if (
        wins.own < (game.maxWinsPerPlayerPerDay ?? DEFAULT_WINS_PER_PLAYER) &&
        wins.all < (game.dailyRedemptionLimit ?? DEFAULT_DAILY_REWARD_LIMIT)
      ) {
        await issueVoucher(tx, {
          tenantId: cafe.id,
          playerId,
          gameId: session.gameId,
          sessionId: session.id,
          rewardTitle: game.rewardTitle,
          createdAt: now,
          // Fixed when won: a later change of the setting does not move it.
          expiresAt: endOfIndiaDay(now, game.voucherValidDays ?? DEFAULT_VOUCHER_VALID_DAYS),
        });
        won = true;
      }
    }
    await tx
      .update(tenantPlayers)
      .set({
        totalAttempts: sql`${tenantPlayers.totalAttempts} + 1`,
        totalWins: sql`${tenantPlayers.totalWins} + ${won ? 1 : 0}`,
        bestScore: sql`greatest(${tenantPlayers.bestScore}, ${judged.score})`,
      })
      .where(and(eq(tenantPlayers.tenantId, cafe.id), eq(tenantPlayers.playerId, playerId)));
  });
  return resultOf(db, cafe, session.id, judged.nearMiss, now);
}

export { highScoreToday };
