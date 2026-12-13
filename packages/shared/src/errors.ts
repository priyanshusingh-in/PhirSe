import { z } from 'zod';

/** Codes the API returns in `{ code, message }`. Add a code when a feature needs it. */
export const ERROR_CODES = [
  'PLATFORM_NOT_LIVE',
  'VALIDATION_ERROR',
  'NOT_FOUND',
  'INTERNAL_ERROR',
  'UNAUTHENTICATED',
] as const;

export const errorCodeSchema = z.enum(ERROR_CODES);
export type ErrorCode = z.infer<typeof errorCodeSchema>;

/** Body of every non-2xx API response. */
export const errorBodySchema = z.object({
  code: errorCodeSchema,
  message: z.string(),
});
export type ErrorBody = z.infer<typeof errorBodySchema>;

/** HTTP status each code is sent with. */
export const ERROR_STATUS = {
  PLATFORM_NOT_LIVE: 503,
  VALIDATION_ERROR: 400,
  NOT_FOUND: 404,
  INTERNAL_ERROR: 500,
  UNAUTHENTICATED: 401,
} as const satisfies Record<ErrorCode, number>;
