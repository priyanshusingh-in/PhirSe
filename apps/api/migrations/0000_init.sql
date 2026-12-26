CREATE TABLE "admin_audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"admin_id" uuid NOT NULL,
	"action" text NOT NULL,
	"target_id" text,
	"payload_json" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "admins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"password_hash" text NOT NULL,
	"totp_secret_encrypted" text,
	"totp_enabled_at" timestamp with time zone,
	"recovery_code_hashes" text[] DEFAULT '{}'::text[] NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admins_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "campaign_recipients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"campaign_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"meta_message_id" text,
	"status" text DEFAULT 'QUEUED' NOT NULL,
	"error_code" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "campaign_recipients_campaign_player" UNIQUE("campaign_id","player_id"),
	CONSTRAINT "campaign_recipients_status" CHECK (status in ('QUEUED', 'SENT', 'DELIVERED', 'FAILED', 'SKIPPED_COOLDOWN'))
);
--> statement-breakpoint
CREATE TABLE "campaigns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"scope" text NOT NULL,
	"segment" text NOT NULL,
	"template_id" text NOT NULL,
	"template_vars_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"recipient_count" integer NOT NULL,
	"unit_price_paise" integer NOT NULL,
	"total_cost_paise" integer NOT NULL,
	"status" text DEFAULT 'PENDING_APPROVAL' NOT NULL,
	"idempotency_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "campaigns_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "campaigns_scope" CHECK (scope in ('CAFE_ONLY', 'NETWORK_ALL')),
	CONSTRAINT "campaigns_status" CHECK (status in ('PENDING_APPROVAL', 'QUEUED', 'SENDING', 'COMPLETED', 'REJECTED')),
	CONSTRAINT "campaigns_amounts" CHECK ("campaigns"."recipient_count" >= 0 and "campaigns"."unit_price_paise" >= 0 and "campaigns"."total_cost_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "cities" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "cities_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "consent_audit_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"player_id" uuid NOT NULL,
	"action" text NOT NULL,
	"scope" text NOT NULL,
	"consent_text_version" text NOT NULL,
	"ip_hash" text,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "consent_audit_logs_action" CHECK (action in ('OPT_IN', 'OPT_OUT', 'ERASURE'))
);
--> statement-breakpoint
CREATE TABLE "email_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "email_tokens_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "email_tokens_purpose" CHECK (purpose in ('VERIFY', 'RESET'))
);
--> statement-breakpoint
CREATE TABLE "game_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"game_id" text NOT NULL,
	"difficulty_seed" text NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"score" integer,
	"won" boolean,
	"telemetry_json" jsonb,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "game_sessions_status" CHECK (status in ('ACTIVE', 'COMPLETED', 'REJECTED_CHEAT'))
);
--> statement-breakpoint
CREATE TABLE "games" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"default_config_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "otp_usage_monthly" (
	"tenant_id" uuid NOT NULL,
	"year_month" text NOT NULL,
	"otps_sent" integer DEFAULT 0 NOT NULL,
	"overage_charged_paise" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "otp_usage_monthly_tenant_id_year_month_pk" PRIMARY KEY("tenant_id","year_month"),
	CONSTRAINT "otp_usage_monthly_year_month" CHECK ("otp_usage_monthly"."year_month" ~ '^[0-9]{4}-(0[1-9]|1[0-2])$')
);
--> statement-breakpoint
CREATE TABLE "otp_verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"phone_hmac" text NOT NULL,
	"tenant_id" uuid,
	"otp_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "otp_verifications_attempts" CHECK ("otp_verifications"."attempts" >= 0)
);
--> statement-breakpoint
CREATE TABLE "platform_config" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"is_platform_live" boolean DEFAULT false NOT NULL,
	"player_coming_soon_headline" text NOT NULL,
	"player_coming_soon_subtext" text NOT NULL,
	"partner_coming_soon_headline" text NOT NULL,
	"partner_coming_soon_subtext" text NOT NULL,
	"support_email" text NOT NULL,
	"sarvam_model_id" text DEFAULT 'sarvam-105b' NOT NULL,
	"sarvam_daily_limit_per_tenant" integer DEFAULT 20 NOT NULL,
	"sarvam_enabled" boolean DEFAULT false NOT NULL,
	"updated_by_admin_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "platform_config_singleton" CHECK ("platform_config"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "platform_pricing" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"base_plan_paise" integer NOT NULL,
	"pro_plan_paise" integer NOT NULL,
	"base_otp_quota" integer NOT NULL,
	"pro_otp_quota" integer NOT NULL,
	"otp_overage_paise" integer NOT NULL,
	"whatsapp_marketing_paise" integer NOT NULL,
	"configured_by_admin_id" uuid NOT NULL,
	"active_from" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "platform_pricing_positive" CHECK ("platform_pricing"."base_plan_paise" > 0 and "platform_pricing"."pro_plan_paise" > 0 and "platform_pricing"."base_otp_quota" > 0 and "platform_pricing"."pro_otp_quota" > 0 and "platform_pricing"."otp_overage_paise" > 0 and "platform_pricing"."whatsapp_marketing_paise" > 0)
);
--> statement-breakpoint
CREATE TABLE "platform_secrets" (
	"key_name" text PRIMARY KEY NOT NULL,
	"value_encrypted_aes256" text NOT NULL,
	"encryption_key_version" integer NOT NULL,
	"masked_hint" text NOT NULL,
	"updated_by_admin_id" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "platform_secrets_key_name" CHECK (key_name in ('SARVAM_API_KEY', 'META_WABA_TOKEN', 'META_APP_SECRET', 'RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET'))
);
--> statement-breakpoint
CREATE TABLE "players" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"phone_hmac" text NOT NULL,
	"phone_encrypted_aes256" text,
	"encryption_key_version" integer,
	"global_opt_out" boolean DEFAULT false NOT NULL,
	"last_blasted_at" timestamp with time zone,
	"last_network_blast_at" timestamp with time zone,
	"erased_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "players_phone_hmac_unique" UNIQUE("phone_hmac")
);
--> statement-breakpoint
CREATE TABLE "tenant_daily_scans" (
	"tenant_id" uuid NOT NULL,
	"day" date NOT NULL,
	"scans" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "tenant_daily_scans_tenant_id_day_pk" PRIMARY KEY("tenant_id","day")
);
--> statement-breakpoint
CREATE TABLE "tenant_games" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"game_id" text NOT NULL,
	"is_enabled" boolean DEFAULT false NOT NULL,
	"display_order" integer DEFAULT 0 NOT NULL,
	"reward_title" text NOT NULL,
	"consolation_text" text,
	"config_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"daily_redemption_limit" integer,
	"max_wins_per_player_per_day" integer,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tenant_games_tenant_game" UNIQUE("tenant_id","game_id")
);
--> statement-breakpoint
CREATE TABLE "tenant_players" (
	"tenant_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"total_attempts" integer DEFAULT 0 NOT NULL,
	"total_wins" integer DEFAULT 0 NOT NULL,
	"best_score" integer DEFAULT 0 NOT NULL,
	"last_blasted_by_tenant_at" timestamp with time zone,
	"consent_cafe_marketing" boolean DEFAULT false NOT NULL,
	"consent_network_marketing" boolean DEFAULT false NOT NULL,
	"consent_version" text,
	"consent_timestamp" timestamp with time zone,
	CONSTRAINT "tenant_players_tenant_id_player_id_pk" PRIMARY KEY("tenant_id","player_id")
);
--> statement-breakpoint
CREATE TABLE "tenants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"owner_email" text NOT NULL,
	"email_verified_at" timestamp with time zone,
	"password_hash" text NOT NULL,
	"plan_tier" text DEFAULT 'BASE' NOT NULL,
	"plan_paid_until" date,
	"branding_json" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"wallet_balance_paise" integer DEFAULT 0 NOT NULL,
	"staff_pin_hash" text,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"city_id" uuid,
	"area" text,
	"address" text,
	"image_key" text,
	"is_listed" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tenants_slug_unique" UNIQUE("slug"),
	CONSTRAINT "tenants_owner_email_unique" UNIQUE("owner_email"),
	CONSTRAINT "tenants_plan_tier" CHECK (plan_tier in ('BASE', 'PRO')),
	CONSTRAINT "tenants_status" CHECK (status in ('ACTIVE', 'SUSPENDED')),
	CONSTRAINT "tenants_wallet_not_negative" CHECK ("tenants"."wallet_balance_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "vouchers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"player_id" uuid NOT NULL,
	"game_id" text NOT NULL,
	"session_id" uuid NOT NULL,
	"code" text NOT NULL,
	"reward_title" text NOT NULL,
	"status" text DEFAULT 'ACTIVE' NOT NULL,
	"pin_failed_attempts" integer DEFAULT 0 NOT NULL,
	"pin_locked_until" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"redeemed_at" timestamp with time zone,
	"redeemed_by_mode" text,
	CONSTRAINT "vouchers_session_id_unique" UNIQUE("session_id"),
	CONSTRAINT "vouchers_code_unique" UNIQUE("code"),
	CONSTRAINT "vouchers_status" CHECK (status in ('ACTIVE', 'REDEEMED', 'EXPIRED', 'PIN_LOCKED')),
	CONSTRAINT "vouchers_redeemed_by_mode" CHECK ("vouchers"."redeemed_by_mode" is null or redeemed_by_mode in ('PIN', 'DASHBOARD')),
	CONSTRAINT "vouchers_pin_failed_attempts" CHECK ("vouchers"."pin_failed_attempts" >= 0)
);
--> statement-breakpoint
CREATE TABLE "wallet_ledger" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"entry_type" text NOT NULL,
	"amount_paise" integer NOT NULL,
	"balance_after_paise" integer NOT NULL,
	"reference_id" text,
	"idempotency_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wallet_ledger_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "wallet_ledger_entry_type" CHECK (entry_type in ('CREDIT_TOPUP', 'DEBIT_OTP_OVERAGE', 'DEBIT_CAMPAIGN_HOLD', 'REFUND_FAILED_DELIVERY', 'ADMIN_ADJUSTMENT')),
	CONSTRAINT "wallet_ledger_balance_not_negative" CHECK ("wallet_ledger"."balance_after_paise" >= 0)
);
--> statement-breakpoint
ALTER TABLE "admin_audit_logs" ADD CONSTRAINT "admin_audit_logs_admin_id_admins_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_recipients" ADD CONSTRAINT "campaign_recipients_campaign_id_campaigns_id_fk" FOREIGN KEY ("campaign_id") REFERENCES "public"."campaigns"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaign_recipients" ADD CONSTRAINT "campaign_recipients_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "campaigns" ADD CONSTRAINT "campaigns_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consent_audit_logs" ADD CONSTRAINT "consent_audit_logs_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "email_tokens" ADD CONSTRAINT "email_tokens_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_sessions" ADD CONSTRAINT "game_sessions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_sessions" ADD CONSTRAINT "game_sessions_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "game_sessions" ADD CONSTRAINT "game_sessions_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "otp_usage_monthly" ADD CONSTRAINT "otp_usage_monthly_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "otp_verifications" ADD CONSTRAINT "otp_verifications_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_config" ADD CONSTRAINT "platform_config_updated_by_admin_id_admins_id_fk" FOREIGN KEY ("updated_by_admin_id") REFERENCES "public"."admins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_pricing" ADD CONSTRAINT "platform_pricing_configured_by_admin_id_admins_id_fk" FOREIGN KEY ("configured_by_admin_id") REFERENCES "public"."admins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_secrets" ADD CONSTRAINT "platform_secrets_updated_by_admin_id_admins_id_fk" FOREIGN KEY ("updated_by_admin_id") REFERENCES "public"."admins"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenant_daily_scans" ADD CONSTRAINT "tenant_daily_scans_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenant_games" ADD CONSTRAINT "tenant_games_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenant_games" ADD CONSTRAINT "tenant_games_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenant_players" ADD CONSTRAINT "tenant_players_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenant_players" ADD CONSTRAINT "tenant_players_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tenants" ADD CONSTRAINT "tenants_city_id_cities_id_fk" FOREIGN KEY ("city_id") REFERENCES "public"."cities"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_game_id_games_id_fk" FOREIGN KEY ("game_id") REFERENCES "public"."games"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_session_id_game_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."game_sessions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wallet_ledger" ADD CONSTRAINT "wallet_ledger_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "otp_verifications_phone_created" ON "otp_verifications" USING btree ("phone_hmac","created_at");--> statement-breakpoint
CREATE INDEX "wallet_ledger_tenant_created" ON "wallet_ledger" USING btree ("tenant_id","created_at");