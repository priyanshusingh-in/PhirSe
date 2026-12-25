-- The consent log is still append-only, with one exception: when a player is erased, the app nulls the IP hash and the
-- browser type of that player's rows. Nothing else can change, and no row can be deleted.
DROP TRIGGER "consent_audit_logs_append_only" ON "consent_audit_logs";
--> statement-breakpoint
CREATE TRIGGER "consent_audit_logs_no_delete" BEFORE DELETE ON "consent_audit_logs" FOR EACH ROW EXECUTE FUNCTION forbid_change();
--> statement-breakpoint
CREATE FUNCTION consent_audit_logs_erase_only() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF (NEW.id, NEW.player_id, NEW.action, NEW.scope, NEW.consent_text_version, NEW.created_at)
		IS DISTINCT FROM (OLD.id, OLD.player_id, OLD.action, OLD.scope, OLD.consent_text_version, OLD.created_at) THEN
		RAISE EXCEPTION 'consent_audit_logs is append-only' USING ERRCODE = 'restrict_violation';
	END IF;
	IF (NEW.ip_hash IS NOT NULL AND NEW.ip_hash IS DISTINCT FROM OLD.ip_hash)
		OR (NEW.user_agent IS NOT NULL AND NEW.user_agent IS DISTINCT FROM OLD.user_agent) THEN
		RAISE EXCEPTION 'consent_audit_logs only allows the IP hash and browser type to be cleared' USING ERRCODE = 'restrict_violation';
	END IF;
	RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER "consent_audit_logs_erase_only" BEFORE UPDATE ON "consent_audit_logs" FOR EACH ROW EXECUTE FUNCTION consent_audit_logs_erase_only();
