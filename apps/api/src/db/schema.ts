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
  'RAZORPAY_KEY_ID',
  'RAZORPAY_KEY_SECRET',
  'RAZORPAY_WEBHOOK_SECRET',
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
    /** The monthly plan price in paise. 0 is a free plan. */
    planPaise: integer('plan_paise').notNull(),
    configuredByAdminId: uuid('configured_by_admin_id').notNull().references(() => admins.id),
    activeFrom: timestamp('active_from', { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [check('platform_pricing_plan_paise', sql`${t.planPaise} >= 0`)],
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
    planPaidUntil: date('plan_paid_until'),
    /** The paid-until date the lapse reminders were sent for, so each goes out once per paid period. */
    planReminderSoonFor: date('plan_reminder_soon_for'),
    planReminderGraceFor: date('plan_reminder_grace_for'),
    brandingJson: jsonb('branding_json').notNull().default(sql`'{}'::jsonb`),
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
    check('tenants_status', oneOf(t.status.name, ['ACTIVE', 'SUSPENDED'])),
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
    maxPlaysPerPlayerPerDay: integer('max_plays_per_player_per_day'),
    voucherValidDays: integer('voucher_valid_days'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('tenant_games_tenant_game').on(t.tenantId, t.gameId),
    check('tenant_games_voucher_valid_days', sql`${t.voucherValidDays} between 1 and 30`),
  ],
);

export const players = pgTable('players', {
  id: uuid('id').primaryKey().defaultRandom(),
  /** HMAC-SHA256 of Google's `sub` under `PLAYER_HMAC_PEPPER`. Google's `sub` never leaves the database in clear. */
  googleSubHmac: text('google_sub_hmac').notNull().unique(),
  emailEncryptedAes256: text('email_encrypted_aes256'),
  encryptionKeyVersion: integer('encryption_key_version'),
  deleteRequestedAt: timestamp('delete_requested_at', { withTimezone: true }),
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

export const tenantDailyScans = pgTable(
  'tenant_daily_scans',
  {
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
    day: date('day').notNull(),
    scans: integer('scans').notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.day] })],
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

/** One row per wrong-PIN lockout at a cafe. Counting them per day caps guessing across all of the cafe's players. */
export const pinLockouts = pgTable(
  'pin_lockouts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
    lockedAt: timestamp('locked_at', { withTimezone: true }).notNull(),
  },
  (t) => [index('pin_lockouts_tenant_locked').on(t.tenantId, t.lockedAt)],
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
    check('campaigns_amounts', sql`${t.recipientCount} >= 0`),
    index('campaigns_tenant_created').on(t.tenantId, t.createdAt),
  ],
);

export const campaignRecipients = pgTable(
  'campaign_recipients',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    campaignId: uuid('campaign_id').notNull().references(() => campaigns.id),
    playerId: uuid('player_id').notNull().references(() => players.id),
    status: text('status').notNull().default('QUEUED'),
    errorCode: text('error_code'),
    /** Set just before the send. A claimed row is never sent a second time. */
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    /** The provider's id for the sent message: a delivery webhook finds the row by it. */
    providerMessageId: text('provider_message_id'),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('campaign_recipients_campaign_player').on(t.campaignId, t.playerId),
    index('campaign_recipients_provider_message').on(t.providerMessageId),
    check(
      'campaign_recipients_status',
      oneOf(t.status.name, ['QUEUED', 'SENT', 'FAILED', 'SKIPPED_COOLDOWN']),
    ),
  ],
);

/** Super-Admin coupon codes. Stored upper case; a use is counted through `coupon_redemptions`. */
export const coupons = pgTable(
  'coupons',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    code: text('code').notNull().unique(),
    percentOff: integer('percent_off').notNull(),
    startsOn: date('starts_on'),
    expiresOn: date('expires_on').notNull(),
    maxUses: integer('max_uses').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdByAdminId: uuid('created_by_admin_id').notNull().references(() => admins.id),
    createdAt: createdAt(),
  },
  (t) => [
    check('coupons_code_upper', sql`${t.code} = upper(${t.code})`),
    check('coupons_code_length', sql`length(${t.code}) between 3 and 40`),
    check('coupons_percent_off', sql`${t.percentOff} between 1 and 100`),
    check('coupons_dates', sql`${t.startsOn} is null or ${t.startsOn} <= ${t.expiresOn}`),
    check('coupons_max_uses', sql`${t.maxUses} >= 1`),
  ],
);

/** A Razorpay order we created. Money is credited only when its signed webhook turns CREATED into PAID, once. */
export const paymentOrders = pgTable(
  'payment_orders',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
    couponId: uuid('coupon_id').references(() => coupons.id),
    discountPaise: integer('discount_paise').notNull().default(0),
    amountPaise: integer('amount_paise').notNull(),
    providerOrderId: text('provider_order_id').unique(),
    status: text('status').notNull().default('CREATED'),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    check('payment_orders_status', sql`(${t.status} = 'CREATED' and ${t.paidAt} is null) or (${t.status} = 'PAID' and ${t.paidAt} is not null)`),
    check('payment_orders_amount', sql`${t.amountPaise} >= 0`),
  ],
);

/** One use of a coupon by a cafe. A cafe may use a coupon once; the coupon's total limit is checked under a row lock. */
export const couponRedemptions = pgTable(
  'coupon_redemptions',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    couponId: uuid('coupon_id').notNull().references(() => coupons.id),
    tenantId: uuid('tenant_id').notNull().references(() => tenants.id),
    paymentOrderId: uuid('payment_order_id').notNull().unique().references(() => paymentOrders.id),
    createdAt: createdAt(),
  },
  (t) => [unique('coupon_redemptions_coupon_tenant').on(t.couponId, t.tenantId)],
);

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
