import type { Db } from '../db/client.ts';
import { adminAuditLogs } from '../db/schema.ts';

/** The database or an open transaction: both can insert. */
export interface AuditWriter {
  insert: Db['insert'];
}

/** Write one admin audit log row. Nothing else: no list or read function. */
export async function writeAudit(
  db: AuditWriter,
  adminId: string,
  action: string,
  options?: { targetId?: string; payload?: unknown },
): Promise<void> {
  await db.insert(adminAuditLogs).values({
    adminId,
    action,
    targetId: options?.targetId ?? null,
    payloadJson: options?.payload ?? null,
  });
}
