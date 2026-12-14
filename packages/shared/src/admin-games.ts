import { z } from 'zod';

/** A game id (its code name): lowercase letters and digits in groups separated by single hyphens, 3 to 40 characters. Chosen at registration and never changes. */
export const gameIdSchema = z
  .string()
  .min(3)
  .max(40)
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'must be lowercase letters and digits separated by single hyphens');
export type GameId = z.infer<typeof gameIdSchema>;

/** A game's default configuration: any JSON object, at most 16384 characters when serialised. Its inner shape belongs to the game's own code. */
export const defaultConfigSchema = z
  .record(z.string(), z.unknown())
  .refine((value) => JSON.stringify(value).length <= 16384, { error: 'default configuration is too large' });
export type DefaultConfig = z.infer<typeof defaultConfigSchema>;

const gameNameSchema = z.string().trim().min(1).max(60);
const gameDescriptionSchema = z.string().trim().max(280);

/** One row of the game catalog as the API returns it. */
export const gameSchema = z.object({
  id: gameIdSchema,
  name: z.string(),
  description: z.string(),
  isActive: z.boolean(),
  defaultConfig: defaultConfigSchema,
  version: z.int().min(1),
  createdAt: z.string(),
});
export type Game = z.infer<typeof gameSchema>;

/** `POST /v1/admin/games` request. The client cannot send `isActive`: a new game always starts inactive. */
export const createGameRequestSchema = z.strictObject({
  id: gameIdSchema,
  name: gameNameSchema,
  description: gameDescriptionSchema.optional(),
  defaultConfig: defaultConfigSchema.optional(),
});
export type CreateGameRequest = z.infer<typeof createGameRequestSchema>;

/** `PATCH /v1/admin/games/:id` request: every field optional, but at least one is required. `id` and `version` can never be set by a client. */
export const gamePatchSchema = z
  .strictObject({
    name: gameNameSchema.optional(),
    description: gameDescriptionSchema.optional(),
    isActive: z.boolean().optional(),
    defaultConfig: defaultConfigSchema.optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0);
export type GamePatch = z.infer<typeof gamePatchSchema>;

export const gamesListResponseSchema = z.object({
  games: z.array(gameSchema),
});
export type GamesListResponse = z.infer<typeof gamesListResponseSchema>;
