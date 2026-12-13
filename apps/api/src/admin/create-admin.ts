import type { Db } from '../db/client.ts';
import { admins, adminAuditLogs } from '../db/schema.ts';
import { hashPassword } from './passwords.ts';

const EMAIL_REGEX = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const MAX_EMAIL_LENGTH = 254;
const MIN_PASSWORD_LENGTH = 12;
const MAX_PASSWORD_LENGTH = 200;
const UNIQUE_VIOLATION = '23505';

/** Drizzle wraps driver errors; walk the cause chain so a Postgres error is still recognised. */
function isUniqueViolation(error: unknown): boolean {
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current !== null && typeof current === 'object' && !seen.has(current)) {
    seen.add(current);
    if ((current as { code?: unknown }).code === UNIQUE_VIOLATION) return true;
    current = (current as { cause?: unknown }).cause;
  }
  return false;
}

/** Create one Super-Admin account inside a single transaction. Throws on invalid input or a duplicate email. */
export async function createAdmin(
  db: Db,
  pepper: string,
  input: { email: string; password: string },
): Promise<{ id: string; email: string }> {
  const email = input.email.trim().toLowerCase();
  const password = input.password;

  if (!EMAIL_REGEX.test(email)) throw new Error('email must be something@something.something with no spaces');
  if (email.length > MAX_EMAIL_LENGTH) throw new Error('email is too long');
  if (password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    throw new Error('password must be between ' + String(MIN_PASSWORD_LENGTH) + ' and ' + String(MAX_PASSWORD_LENGTH) + ' characters');
  }

  const passwordHash = await hashPassword(db, pepper, password);

  try {
    const result = await db.transaction(async (tx) => {
      const inserted = await tx
        .insert(admins)
        .values({ email, passwordHash })
        .returning({ id: admins.id, email: admins.email });
      const admin = inserted[0];
      if (!admin) throw new Error('could not create the admin');

      await tx.insert(adminAuditLogs).values({
        adminId: admin.id,
        action: 'ADMIN_CREATED',
        targetId: admin.id,
        payloadJson: { via: 'cli' },
      });

      return admin;
    });
    return { id: result.id, email: result.email };
  } catch (error) {
    // The unique index on `admins.email` is the only place this can happen; never leak the SQL text.
    if (isUniqueViolation(error)) throw new Error(`an admin with the email ${email} already exists`, { cause: error });
    throw error;
  }
}
