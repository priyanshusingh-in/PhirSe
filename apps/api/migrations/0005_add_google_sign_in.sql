ALTER TABLE "players" ADD COLUMN "google_sub_hmac" text;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "email_encrypted_aes256" text;--> statement-breakpoint
ALTER TABLE "players" ADD COLUMN "delete_requested_at" timestamp with time zone;