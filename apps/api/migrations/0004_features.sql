CREATE TABLE "meta_alerts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"field" text NOT NULL,
	"event" text NOT NULL,
	"detail" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "owner_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "owner_sessions_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "payment_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tenant_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"plan_tier" text,
	"amount_paise" integer NOT NULL,
	"provider_order_id" text,
	"status" text DEFAULT 'CREATED' NOT NULL,
	"paid_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_orders_provider_order_id_unique" UNIQUE("provider_order_id"),
	CONSTRAINT "payment_orders_kind" CHECK (kind in ('TOPUP', 'SUBSCRIPTION')),
	CONSTRAINT "payment_orders_plan_tier" CHECK (("payment_orders"."kind" = 'SUBSCRIPTION') = ("payment_orders"."plan_tier" is not null)),
	CONSTRAINT "payment_orders_status" CHECK (("payment_orders"."status" = 'CREATED' and "payment_orders"."paid_at" is null) or ("payment_orders"."status" = 'PAID' and "payment_orders"."paid_at" is not null)),
	CONSTRAINT "payment_orders_amount" CHECK ("payment_orders"."amount_paise" > 0)
);
--> statement-breakpoint
CREATE TABLE "player_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"player_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "player_sessions_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "campaign_recipients" ADD COLUMN "claimed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "platform_config" ADD COLUMN "grievance_name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_config" ADD COLUMN "grievance_email" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_config" ADD COLUMN "otp_daily_limit_global" integer DEFAULT 5000 NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_config" ADD COLUMN "otp_daily_limit_per_tenant" integer DEFAULT 500 NOT NULL;--> statement-breakpoint
ALTER TABLE "platform_config" ADD COLUMN "otp_override_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "vouchers" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "owner_sessions" ADD CONSTRAINT "owner_sessions_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_orders" ADD CONSTRAINT "payment_orders_tenant_id_tenants_id_fk" FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_sessions" ADD CONSTRAINT "player_sessions_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "meta_alerts_created" ON "meta_alerts" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "owner_sessions_tenant" ON "owner_sessions" USING btree ("tenant_id");--> statement-breakpoint
CREATE INDEX "player_sessions_player" ON "player_sessions" USING btree ("player_id");--> statement-breakpoint
CREATE INDEX "admin_audit_logs_created" ON "admin_audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "campaign_recipients_message" ON "campaign_recipients" USING btree ("meta_message_id");--> statement-breakpoint
CREATE INDEX "campaigns_tenant_created" ON "campaigns" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE INDEX "consent_audit_logs_created" ON "consent_audit_logs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "game_sessions_tenant_started" ON "game_sessions" USING btree ("tenant_id","started_at");--> statement-breakpoint
CREATE INDEX "game_sessions_player_started" ON "game_sessions" USING btree ("player_id","started_at");--> statement-breakpoint
CREATE INDEX "otp_verifications_created" ON "otp_verifications" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "otp_verifications_tenant_created" ON "otp_verifications" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE INDEX "tenant_players_player" ON "tenant_players" USING btree ("player_id");--> statement-breakpoint
CREATE INDEX "vouchers_tenant_created" ON "vouchers" USING btree ("tenant_id","created_at");--> statement-breakpoint
CREATE INDEX "vouchers_player_created" ON "vouchers" USING btree ("player_id","created_at");--> statement-breakpoint
ALTER TABLE "vouchers" ADD CONSTRAINT "vouchers_redeemed_fields" CHECK (("vouchers"."status" = 'REDEEMED') = ("vouchers"."redeemed_at" is not null and "vouchers"."redeemed_by_mode" is not null));