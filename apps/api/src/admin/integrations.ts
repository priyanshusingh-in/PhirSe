import { SARVAM_MODELS, SECRET_NAMES, type IntegrationSecret, type SarvamModel, type SarvamSettings, type SarvamSettingsPatch, type SecretName } from '@phirse/shared';
import { eq } from 'drizzle-orm';
import { decrypt, encrypt, packEncrypted, unpackEncrypted, type KeyRing } from '../crypto';
import type { Db } from '../db/client';
import { platformConfig, platformSecrets } from '../db/schema';
import { AppError } from '../errors';
import { writeAudit } from './audit.ts';

const CONFIG_NOT_FOUND = 'Platform config is not set up; run the seed';
const CONFIG_TARGET = 'platform_config';

/**
 * The hint stored with a secret: the last four characters only when the value is at least 16
 * characters long, otherwise eight bullets and no characters at all.
 */
export function maskedHint(value: string): string {
  return value.length >= 16 ? `••••${value.slice(-4)}` : '••••••••';
}

function toSettings(row: typeof platformConfig.$inferSelect): SarvamSettings {
  const model = SARVAM_MODELS.find((candidate) => candidate === row.sarvamModelId);
  if (model === undefined) throw new AppError('INTERNAL_ERROR', 'Something went wrong');
  return {
    model,
    dailyLimitPerTenant: row.sarvamDailyLimitPerTenant,
    enabled: row.sarvamEnabled,
  };
}

/** All six secret names in order: configured ones carry their hint and update time, never the value. */
export async function listSecrets(db: Db): Promise<IntegrationSecret[]> {
  const rows = await db.select().from(platformSecrets);
  const byName = new Map(rows.map((row) => [row.keyName, row]));
  return SECRET_NAMES.map((keyName): IntegrationSecret => {
    const row = byName.get(keyName);
    if (row === undefined) return { keyName, configured: false, maskedHint: null, updatedAt: null };
    return {
      keyName,
      configured: true,
      maskedHint: row.maskedHint,
      updatedAt: row.updatedAt.toISOString(),
    };
  });
}

/** Encrypt and upsert one secret, audit it, and return its list item. The value never leaves this function. */
export async function putSecret(
  db: Db,
  ring: KeyRing,
  adminId: string,
  keyName: SecretName,
  value: string,
): Promise<IntegrationSecret> {
  return db.transaction(async (tx) => {
    const encrypted = packEncrypted(await encrypt(ring, value));
    const values = {
      valueEncryptedAes256: encrypted,
      encryptionKeyVersion: ring.current,
      maskedHint: maskedHint(value),
      updatedByAdminId: adminId,
      updatedAt: new Date(),
    };
    const rows = await tx
      .insert(platformSecrets)
      .values({ keyName, ...values })
      .onConflictDoUpdate({ target: platformSecrets.keyName, set: values })
      .returning();
    const row = rows[0];
    if (row === undefined) throw new AppError('INTERNAL_ERROR', 'Something went wrong');
    await writeAudit(tx, adminId, 'INTEGRATION_SECRET_SET', { targetId: keyName, payload: {} });
    return {
      keyName,
      configured: true,
      maskedHint: row.maskedHint,
      updatedAt: row.updatedAt.toISOString(),
    };
  });
}

/**
 * Decrypt one saved secret for a connection test. Returns null when the name was never saved.
 * The value is only ever passed to the vendor call in memory: never logged, returned or audited.
 */
export async function readSecret(db: Db, ring: KeyRing, keyName: SecretName): Promise<string | null> {
  const rows = await db
    .select()
    .from(platformSecrets)
    .where(eq(platformSecrets.keyName, keyName))
    .limit(1);
  const row = rows[0];
  if (row === undefined) return null;
  return decrypt(ring, unpackEncrypted(row.valueEncryptedAes256));
}

/** The Sarvam settings. Throws NOT_FOUND when the seed never ran. */
export async function getSarvamSettings(db: Db): Promise<SarvamSettings> {
  const rows = await db.select().from(platformConfig).limit(1);
  const row = rows[0];
  if (row === undefined) throw new AppError('NOT_FOUND', CONFIG_NOT_FOUND);
  return toSettings(row);
}

/**
 * Patch the Sarvam settings in one transaction. A no-op patch writes nothing. Turning Sarvam on
 * needs a saved `SARVAM_API_KEY`; without one the whole patch is refused with 409 SECRET_NOT_CONFIGURED.
 */
export async function updateSarvamSettings(
  db: Db,
  adminId: string,
  patch: SarvamSettingsPatch,
): Promise<SarvamSettings> {
  return db.transaction(async (tx) => {
    const locked = await tx.select().from(platformConfig).for('update').limit(1);
    const current = locked[0];
    if (current === undefined) throw new AppError('NOT_FOUND', CONFIG_NOT_FOUND);

    const changes: Record<string, { from: string | number | boolean; to: string | number | boolean }> = {};
    const set: Partial<{
      sarvamModelId: SarvamModel;
      sarvamDailyLimitPerTenant: number;
      sarvamEnabled: boolean;
      updatedByAdminId: string;
      updatedAt: Date;
    }> = {};

    if (patch.model !== undefined && patch.model !== current.sarvamModelId) {
      changes.model = { from: current.sarvamModelId, to: patch.model };
      set.sarvamModelId = patch.model;
    }
    if (patch.dailyLimitPerTenant !== undefined && patch.dailyLimitPerTenant !== current.sarvamDailyLimitPerTenant) {
      changes.dailyLimitPerTenant = { from: current.sarvamDailyLimitPerTenant, to: patch.dailyLimitPerTenant };
      set.sarvamDailyLimitPerTenant = patch.dailyLimitPerTenant;
    }
    const enabling = patch.enabled === true && !current.sarvamEnabled;
    if (patch.enabled !== undefined && patch.enabled !== current.sarvamEnabled) {
      changes.enabled = { from: current.sarvamEnabled, to: patch.enabled };
      set.sarvamEnabled = patch.enabled;
    }

    if (Object.keys(changes).length === 0) return toSettings(current);

    // Same idea as the pricing guard: Sarvam cannot be turned on without its API key.
    if (enabling) {
      const key = await tx
        .select({ keyName: platformSecrets.keyName })
        .from(platformSecrets)
        .where(eq(platformSecrets.keyName, 'SARVAM_API_KEY'))
        .limit(1);
      if (key.length === 0) throw new AppError('SECRET_NOT_CONFIGURED', 'Save the Sarvam API key before turning Sarvam on');
    }

    set.updatedByAdminId = adminId;
    set.updatedAt = new Date();
    const updated = await tx.update(platformConfig).set(set).where(eq(platformConfig.id, 1)).returning();
    const row = updated[0];
    if (row === undefined) throw new AppError('NOT_FOUND', CONFIG_NOT_FOUND);
    await writeAudit(tx, adminId, 'SARVAM_SETTINGS_UPDATED', { targetId: CONFIG_TARGET, payload: { changes } });
    return toSettings(row);
  });
}
