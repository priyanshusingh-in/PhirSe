import { z } from 'zod';

/** The six third-party secrets, in the order the dashboard lists them. The database refuses any other key name. */
export const SECRET_NAMES = [
  'SARVAM_API_KEY',
  'META_WABA_TOKEN',
  'META_APP_SECRET',
  'RAZORPAY_KEY_ID',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
] as const;

export const secretNameSchema = z.enum(SECRET_NAMES);
export type SecretName = z.infer<typeof secretNameSchema>;

/** A pasted vendor token: 8 to 2048 characters after trimming, with no whitespace inside. */
export const secretValueSchema = z
  .string()
  .trim()
  .min(8)
  .max(2048)
  .regex(/^\S+$/, 'must not contain whitespace');

/** `PUT /v1/admin/integrations/secrets` request. Secrets are write-only; replacing is the only change. */
export const putSecretRequestSchema = z.strictObject({
  keyName: secretNameSchema,
  value: secretValueSchema,
});
export type PutSecretRequest = z.infer<typeof putSecretRequestSchema>;

/** One row of `GET /v1/admin/integrations/secrets`: never the value, only a masked hint. */
export const integrationSecretSchema = z
  .object({
    keyName: secretNameSchema,
    configured: z.boolean(),
    maskedHint: z.string().nullable(),
    updatedAt: z.string().nullable(),
  })
  .refine(
    (item) =>
      item.configured
        ? item.maskedHint !== null && item.updatedAt !== null
        : item.maskedHint === null && item.updatedAt === null,
    { error: 'a configured secret needs a hint and a date' },
  );
export type IntegrationSecret = z.infer<typeof integrationSecretSchema>;

export const secretsListResponseSchema = z.object({
  secrets: z.array(integrationSecretSchema),
});
export type SecretsListResponse = z.infer<typeof secretsListResponseSchema>;

export const SARVAM_MODELS = ['sarvam-105b', 'sarvam-105b-conversations'] as const;
export type SarvamModel = (typeof SARVAM_MODELS)[number];

/** `GET /v1/admin/integrations/sarvam` response: the Sarvam columns of `platform_config`. */
export const sarvamSettingsSchema = z.object({
  model: z.enum(SARVAM_MODELS),
  dailyLimitPerTenant: z.int().min(1).max(1000),
  enabled: z.boolean(),
});
export type SarvamSettings = z.infer<typeof sarvamSettingsSchema>;

/** `PATCH /v1/admin/integrations/sarvam` request: every field optional, at least one required. */
export const sarvamSettingsPatchSchema = z
  .strictObject({
    model: z.enum(SARVAM_MODELS).optional(),
    dailyLimitPerTenant: z.int().min(1).max(1000).optional(),
    enabled: z.boolean().optional(),
  })
  .refine((patch) => Object.keys(patch).length > 0);
export type SarvamSettingsPatch = z.infer<typeof sarvamSettingsPatchSchema>;

/** Why a connection test failed. Never vendor text: a fixed set of reasons. */
export const TEST_FAILURE_REASONS = ['REJECTED_KEY', 'VENDOR_LIMIT', 'UNREACHABLE', 'UNEXPECTED_RESPONSE'] as const;

/** The answer of `POST /v1/admin/integrations/{sarvam,razorpay}/test`: a small, fixed shape. */
export const integrationTestResultSchema = z.discriminatedUnion('ok', [
  z.strictObject({ ok: z.literal(true) }),
  z.strictObject({ ok: z.literal(false), reason: z.enum(TEST_FAILURE_REASONS) }),
]);
export type IntegrationTestResult = z.infer<typeof integrationTestResultSchema>;
