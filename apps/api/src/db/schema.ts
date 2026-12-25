// Tables from spec 9.1. Enum-like columns are text with a CHECK constraint so the database refuses bad values.
import { sql, type SQL } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const oneOf = (column: string, values: readonly string[]): SQL =>
  sql.raw(`${column} in (${values.map((v) => `'${v}'`).join(', ')})`);

export const SECRET_NAMES = [
  'SARVAM_API_KEY',
  'META_WABA_TOKEN',
  'META_APP_SECRET',
  'RAZORPAY_KEY_ID',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
] as const;
export const LEDGER_ENTRY_TYPES = [
  'CREDIT_TOPUP',
  'DEBIT_OTP_OVERAGE',
  'DEBIT_CAMPAIGN_HOLD',
  'REFUND_FAILED_DELIVERY',
  'ADMIN_ADJUSTMENT',
] as const;

export const admins = pgTable('admins', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  totpSecretEncrypted: text('totp_secret_encrypted'),
  totpEnabledAt: timestamp('totp_enabled_at', { withTimezone: true }),
  totpLastStep: integer('totp_last_step'),
  recoveryCodeHashes: text('recovery_code_hashes').array().notNull().default(sql`'{}'::text[]`),
  createdAt: createdAt(),
});

export const adminSessions = pgTable('admin_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  adminId: uuid('admin_id').notNull().references(() => admins.id),
  tokenHash: text('token_hash').notNull().unique(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
}, (t) => [index('admin_sessions_admin_id').on(t.adminId)]);

export const adminAuditLogs = pgTable('admin_audit_logs', {
  id: uuid('id').primaryKey().defaultRandom(),
  adminId: uuid('admin_id').notNull().references(() => admins.id),
  action: text('action').notNull(),
  targetId: text('target_id'),
  payloadJson: jsonb('payload_json'),
  createdAt: createdAt(),
}, (t) => [index('admin_audit_logs_created').on(t.createdAt)]);

export const platformConfig = pgTable(
  'platform_config',
  {
    id: integer('id').primaryKey().default(1),
    isPlatformLive: boolean('is_platform_live').notNull().default(false),
    playerComingSoonHeadline: text('player_coming_soon_headline').notNull(),
    playerComingSoonSubtext: text('player_coming_soon_subtext').notNull(),
    partnerComingSoonHeadline: text('partner_coming_soon_headline').notNull(),
    partnerComingSoonSubtext: text('partner_coming_soon_subtext').notNull(),
    supportEmail: text('support_email').notNull(),
    grievanceName: text('grievance_name').notNull().default(''),
    grievanceEmail: text('grievance_email').notNull().default(''),
    otpDailyLimitGlobal: integer('otp_daily_limit_global').notNull().default(5000),
    otpDailyLimitPerTenant: integer('otp_daily_limit_per_tenant').notNull().default(500),
    /** Until this time the two daily limits above are ignored. */
    otpOverrideUntil: timestamp('otp_override_until', { withTimezone: true }),
    sarvamModelId: text('sarvam_model_id').notNull().default('sarvam-105b'),
    sarvamDailyLimitPerTenant: integer('sarvam_daily_limit_per_tenant').notNull().default(20),
    sarvamEnabled: boolean('sarvam_enabled').notNull().default(false),
    updatedByAdminId: uuid('updated_by_admin_id').references(() => admins.id),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check('platform_config_singleton', sql`${t.id} = 1`)],
);

export const platformSecrets = pgTable(
  'platform_secrets',
  {
    keyName: text('key_name').primaryKey(),
    valueEncryptedAes256: text('value_encrypted_aes256').notNull(),
    encryptionKeyVersion: integer('encryption_key_version').notNull(),
    maskedHint: text('masked_hint').notNull(),
    updatedByAdminId: uuid('updated_by_admin_id').references(() => admins.id),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [check('platform_secrets_key_name', oneOf(t.keyName.name, SECRET_NAMES))],
);

/** No row is seeded: the Launch Gate refuses activation until pricing exists. */
export const platformPricing = pgTable(
  'platform_pricing',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    basePlanPaise: integer('base_plan_paise').notNull(),
    proPlanPaise: integer('pro_plan_paise').notNull(),
    baseOtpQuota: integer('base_otp_quota').notNull(),
    proOtpQuota: integer('pro_otp_quota').notNull(),
    otpOveragePaise: integer('otp_overage_paise').notNull(),
    whatsappMarketingPaise: integer('whatsapp_marketing_paise').notNull(),
    configuredByAdminId: uuid('configured_by_admin_id').notNull().references(() => admins.id),
    activeFrom: timestamp('active_from', { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [
    check(
      'platform_pricing_positive',
      sql`${t.basePlanPaise} > 0 and ${t.proPlanPaise} > 0 and ${t.baseOtpQuota} > 0 and ${t.proOtpQuota} > 0 and ${t.otpOveragePaise} > 0 and ${t.whatsappMarketingPaise} > 0`,
    ),
  ],
);

export const games = pgTable('games', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  description: text('description').notNull().default(''),
  isActive: boolean('is_active').notNull().default(true),
  defaultConfigJson: jsonb('default_config_json').notNull().default(sql`'{}'::jsonb`),
  version: integer('version').notNull().default(1),
  createdAt: createdAt(),
});

export const cities = pgTable('cities', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull().unique(),
  isActive: boolean('is_active').notNull().default(true),
});

export const tenants = pgTable(
  'tenants',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    ownerEmail: text('owner_email').notNull().unique(),
    emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
    passwordHash: text('password_hash').notNull(),
    planTier: text('plan_tier').notNull().default('BASE'),
    planPaidUntil: date('plan_paid_until'),
    brandingJson: jsonb('branding_json').notNull().default(sql`'{}'::jsonb`),
    walletBalancePaise: integer('wallet_balance_paise').notNull().default(0),
    staffPinHash: text('staff_pin_hash'),
    status: text('status').notNull().default('ACTIVE'),
    cityId: uuid('city_id').references(() => cities.id),
    area: text('area'),
    address: text('address'),
    imageKey: text('image_key'),
    isListed: boolean('is_listed').notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    check('tenants_plan_tier', oneOf(t.planTier.name, ['BASE', 'PRO'])),
    check('tenants_status', oneOf(t.status.name, ['ACTIVE', 'SUSPENDED'])),
    check('tenants_wallet_not_negative', sql`${t.walletBalancePaise} >= 0`),
  ],
);

/** Owner sign-in: a random token in an HttpOnly cookie, only its SHA-256 stored. */
export const ownerSessions = pgTable('owner_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (t) => [index('owner_sessions_tenant').on(t.tenantId)]);

export const emailTokens = pgTable('email_tokens', {
  id: uuid('id').primaryKey().defaultRandom(),
  tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
  purpose: text('purpose').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [check('email_tokens_purpose', oneOf(t.purpose.name, ['VERIFY', 'RESET']))]);

export const tenantGames = pgTable(
  'tenant_games',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
    gameId: text('game_id').notNull().references(() => games.id),
    isEnabled: boolean('is_enabled').notNull().default(false),
    displayOrder: integer('display_order').notNull().default(0),
    rewardTitle: text('reward_title').notNull(),
    consolationText: text('consolation_text'),
    configJson: jsonb('config_json').notNull().default(sql`'{}'::jsonb`),
    dailyRedemptionLimit: integer('daily_redemption_limit'),
    maxWinsPerPlayerPerDay: integer('max_wins_per_player_per_day'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [unique('tenant_games_tenant_game').on(t.tenantId, t.gameId)],
);

export const players = pgTable('players', {
  id: uuid('id').primaryKey().defaultRandom(),
  phoneHmac: text('phone_hmac').notNull().unique(),
  phoneEncryptedAes256: text('phone_encrypted_aes256'),
  encryptionKeyVersion: integer('encryption_key_version'),
  globalOptOut: boolean('global_opt_out').notNull().default(false),
  lastBlastedAt: timestamp('last_blasted_at', { withTimezone: true }),
  lastNetworkBlastAt: timestamp('last_network_blast_at', { withTimezone: true }),
  erasedAt: timestamp('erased_at', { withTimezone: true }),
  createdAt: createdAt(),
});

/** Player sign-in, valid at every cafe for 30 days. */
export const playerSessions = pgTable('player_sessions', {
  id: uuid('id').primaryKey().defaultRandom(),
  playerId: uuid('player_id').notNull().references(() => players.id),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (t) => [index('player_sessions_player').on(t.playerId)]);

export const otpVerifications = pgTable(
  'otp_verifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    phoneHmac: text('phone_hmac').notNull(),
    tenantId: uuid('tenant_id').references(() => tenants.id),
    otpHash: text('otp_hash').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    attempts: integer('attempts').notNull().default(0),
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    check('otp_verifications_attempts', sql`${t.attempts} >= 0`),
    index('otp_verifications_phone_created').on(t.phoneHmac, t.createdAt),
    index('otp_verifications_created').on(t.createdAt),
    index('otp_verifications_tenant_created').on(t.tenantId, t.createdAt),
  ],
);

export const tenantDailyScans = pgTable(
  'tenant_daily_scans',
  {
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
    day: date('day').notNull(),
    scans: integer('scans').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.day] })],
);

export const otpUsageMonthly = pgTable(
  'otp_usage_monthly',
  {
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
    yearMonth: text('year_month').notNull(),
    otpsSent: integer('otps_sent').notNull().default(0),
    overageChargedPaise: integer('overage_charged_paise').notNull().default(0),
  },
  (t) => [
    primaryKey({ columns: [t.tenantId, t.yearMonth] }),
    check('otp_usage_monthly_year_month', sql`${t.yearMonth} ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'`),
  ],
);

export const tenantPlayers = pgTable(
  'tenant_players',
  {
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
    playerId: uuid('player_id').notNull().references(() => players.id),
    totalAttempts: integer('total_attempts').notNull().default(0),
    totalWins: integer('total_wins').notNull().default(0),
    bestScore: integer('best_score').notNull().default(0),
    lastBlastedByTenantAt: timestamp('last_blasted_by_tenant_at', { withTimezone: true }),
    consentCafeMarketing: boolean('consent_cafe_marketing').notNull().default(false),
    consentNetworkMarketing: boolean('consent_network_marketing').notNull().default(false),
    consentVersion: text('consent_version'),
    consentTimestamp: timestamp('consent_timestamp', { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.playerId] }), index('tenant_players_player').on(t.playerId)],
);

export const gameSessions = pgTable(
  'game_sessions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
    playerId: uuid('player_id').notNull().references(() => players.id),
    gameId: text('game_id').notNull().references(() => games.id),
    difficultySeed: text('difficulty_seed').notNull(),
    status: text('status').notNull().default('ACTIVE'),
    score: integer('score'),
    won: boolean('won'),
    telemetryJson: jsonb('telemetry_json'),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (t) => [
    check('game_sessions_status', oneOf(t.status.name, ['ACTIVE', 'COMPLETED', 'REJECTED_CHEAT'])),
    index('game_sessions_tenant_started').on(t.tenantId, t.startedAt),
    index('game_sessions_player_started').on(t.playerId, t.startedAt),
  ],
);

export const vouchers = pgTable(
  'vouchers',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
    playerId: uuid('player_id').notNull().references(() => players.id),
    gameId: text('game_id').notNull().references(() => games.id),
    sessionId: uuid('session_id').notNull().unique().references(() => gameSessions.id),
    code: text('code').notNull().unique(),
    rewardTitle: text('reward_title').notNull(),
    status: text('status').notNull().default('ACTIVE'),
    pinFailedAttempts: integer('pin_failed_attempts').notNull().default(0),
    pinLockedUntil: timestamp('pin_locked_until', { withTimezone: true }),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    redeemedAt: timestamp('redeemed_at', { withTimezone: true }),
    redeemedByMode: text('redeemed_by_mode'),
    createdAt: createdAt(),
  },
  (t) => [
    check('vouchers_status', oneOf(t.status.name, ['ACTIVE', 'REDEEMED', 'EXPIRED', 'PIN_LOCKED'])),
    check('vouchers_redeemed_by_mode', sql`${t.redeemedByMode} is null or ${oneOf(t.redeemedByMode.name, ['PIN', 'DASHBOARD'])}`),
    check('vouchers_pin_failed_attempts', sql`${t.pinFailedAttempts} >= 0`),
    check('vouchers_redeemed_fields', sql`(${t.status} = 'REDEEMED') = (${t.redeemedAt} is not null and ${t.redeemedByMode} is not null)`),
    index('vouchers_tenant_created').on(t.tenantId, t.createdAt),
    index('vouchers_player_created').on(t.playerId, t.createdAt),
  ],
);

export const campaigns = pgTable(
  'campaigns',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
    scope: text('scope').notNull(),
    segment: text('segment').notNull(),
    templateId: text('template_id').notNull(),
    templateVarsJson: jsonb('template_vars_json').notNull().default(sql`'{}'::jsonb`),
    recipientCount: integer('recipient_count').notNull(),
    unitPricePaise: integer('unit_price_paise').notNull(),
    totalCostPaise: integer('total_cost_paise').notNull(),
    status: text('status').notNull().default('PENDING_APPROVAL'),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    createdAt: createdAt(),
  },
  (t) => [
    check('campaigns_scope', oneOf(t.scope.name, ['CAFE_ONLY', 'NETWORK_ALL'])),
    check(
      'campaigns_status',
      oneOf(t.status.name, ['PENDING_APPROVAL', 'QUEUED', 'SENDING', 'COMPLETED', 'REJECTED']),
    ),
    check('campaigns_amounts', sql`${t.recipientCount} >= 0 and ${t.unitPricePaise} >= 0 and ${t.totalCostPaise} >= 0`),
    index('campaigns_tenant_created').on(t.tenantId, t.createdAt),
  ],
);

export const campaignRecipients = pgTable(
  'campaign_recipients',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    campaignId: uuid('campaign_id').notNull().references(() => campaigns.id),
    playerId: uuid('player_id').notNull().references(() => players.id),
    metaMessageId: text('meta_message_id'),
    status: text('status').notNull().default('QUEUED'),
    errorCode: text('error_code'),
    /** Set just before the call to Meta. A claimed row is never sent a second time. */
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('campaign_recipients_campaign_player').on(t.campaignId, t.playerId),
    index('campaign_recipients_message').on(t.metaMessageId),
    check(
      'campaign_recipients_status',
      oneOf(t.status.name, ['QUEUED', 'SENT', 'DELIVERED', 'FAILED', 'SKIPPED_COOLDOWN']),
    ),
  ],
);

export const walletLedger = pgTable(
  'wallet_ledger',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
    entryType: text('entry_type').notNull(),
    amountPaise: integer('amount_paise').notNull(),
    balanceAfterPaise: integer('balance_after_paise').notNull(),
    referenceId: text('reference_id'),
    idempotencyKey: text('idempotency_key').notNull().unique(),
    createdAt: createdAt(),
  },
  (t) => [
    check('wallet_ledger_entry_type', oneOf(t.entryType.name, LEDGER_ENTRY_TYPES)),
    check('wallet_ledger_balance_not_negative', sql`${t.balanceAfterPaise} >= 0`),
    index('wallet_ledger_tenant_created').on(t.tenantId, t.createdAt),
  ],
);

/** A Razorpay order we created. Money is credited only when its signed webhook turns CREATED into PAID, once. */
export const paymentOrders = pgTable(
  'payment_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
    kind: text('kind').notNull(),
    planTier: text('plan_tier'),
    amountPaise: integer('amount_paise').notNull(),
    providerOrderId: text('provider_order_id').unique(),
    status: text('status').notNull().default('CREATED'),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    check('payment_orders_kind', oneOf(t.kind.name, ['TOPUP', 'SUBSCRIPTION'])),
    check('payment_orders_plan_tier', sql`(${t.kind} = 'SUBSCRIPTION') = (${t.planTier} is not null)`),
    check('payment_orders_status', sql`(${t.status} = 'CREATED' and ${t.paidAt} is null) or (${t.status} = 'PAID' and ${t.paidAt} is not null)`),
    check('payment_orders_amount', sql`${t.amountPaise} > 0`),
  ],
);

/** Quality, limit and template notices from Meta, for the compliance tab. */
export const metaAlerts = pgTable('meta_alerts', {
  id: uuid('id').primaryKey().defaultRandom(),
  field: text('field').notNull(),
  event: text('event').notNull(),
  detail: text('detail').notNull().default(''),
  createdAt: createdAt(),
}, (t) => [index('meta_alerts_created').on(t.createdAt)]);

export const consentAuditLogs = pgTable(
  'consent_audit_logs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    playerId: uuid('player_id').notNull().references(() => players.id),
    action: text('action').notNull(),
    scope: text('scope').notNull(),
    consentTextVersion: text('consent_text_version').notNull(),
    ipHash: text('ip_hash'),
    userAgent: text('user_agent'),
    createdAt: createdAt(),
  },
  (t) => [
    check('consent_audit_logs_action', oneOf(t.action.name, ['OPT_IN', 'OPT_OUT', 'ERASURE'])),
    index('consent_audit_logs_created').on(t.createdAt),
  ],
);
