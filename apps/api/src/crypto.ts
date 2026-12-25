// Peppered hashes and AES-256-GCM (spec 5.2). Web Crypto only, so it runs in Workers and Node.

const encoder = new TextEncoder();

function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function hmac(hash: 'SHA-256' | 'SHA-384', secret: string, message: string): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash }, false, ['sign']);
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
}

async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  return Array.from(await hmac('SHA-256', secret, message), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Compare two strings without stopping at the first difference. */
export function safeEqual(a: string, b: string): boolean {
  const x = encoder.encode(a);
  const y = encoder.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < x.length; i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

/** `players.phone_hmac`: HMAC-SHA256 of the phone number under `PHONE_HMAC_PEPPER`. */
export const phoneHmac = (pepper: string, phone: string) => hmacSha256Hex(pepper, phone);

/** `tenants.staff_pin_hash`: HMAC-SHA256(STAFF_PIN_PEPPER, tenant_id || pin). */
export const staffPinHash = (pepper: string, tenantId: string, pin: string) =>
  hmacSha256Hex(pepper, tenantId + pin);

/** `otp_verifications.otp_hash`: HMAC-SHA256(OTP_PEPPER, tenant_id || phone_hmac || otp). A privacy-page OTP has no tenant. */
export const otpHash = (pepper: string, tenantId: string | null, phoneHmacValue: string, otp: string) =>
  hmacSha256Hex(pepper, (tenantId ?? '') + phoneHmacValue + otp);

/**
 * The token in an offer's stop link: the player id and its signature. It does not expire, because an old message must
 * still be able to stop the next one. The prefix keeps this use of the pepper apart from phone hashes.
 */
export const optOutToken = async (pepper: string, playerId: string) =>
  `${playerId}.${await hmacSha256Hex(pepper, `opt-out:${playerId}`)}`;

/** The player a stop link was made for, or null when the token was not made by us. */
export async function optOutPlayerId(pepper: string, token: string): Promise<string | null> {
  const playerId = /^([0-9a-f-]{36})\./.exec(token)?.[1];
  if (playerId === undefined) return null;
  return safeEqual(token, await optOutToken(pepper, playerId)) ? playerId : null;
}

/** SHA-256 of UTF-8 text, lowercase hex. Used for session token hashes. */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(text));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * What the Worker passes to Postgres `crypt()` instead of the raw password:
 * base64(HMAC-SHA384(key = PASSWORD_PEPPER, message = password)). 64 characters, under bcrypt's 72 byte limit.
 */
export async function passwordPrehash(pepper: string, password: string): Promise<string> {
  return toBase64(await hmac('SHA-384', pepper, password));
}

/** AES-256-GCM keys by version, from the `ENCRYPTION_KEYS` secret. New data uses `current`; old versions stay for decrypting. */
export interface KeyRing {
  current: number;
  keys: Record<number, string>;
}

export interface Encrypted {
  keyVersion: number;
  /** `base64(iv).base64(ciphertext + auth tag)` */
  value: string;
}

/** Parse the `ENCRYPTION_KEYS` Worker secret. Error messages name the version, never the key. */
export function parseKeyRing(text: string): KeyRing {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text) as unknown;
  } catch {
    throw new Error('ENCRYPTION_KEYS is not valid JSON');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('ENCRYPTION_KEYS must be a JSON object');
  }

  const raw = parsed as { current?: unknown; keys?: unknown };
  if (typeof raw.current !== 'number' || !Number.isInteger(raw.current)) {
    throw new Error('ENCRYPTION_KEYS needs an integer "current"');
  }
  if (typeof raw.keys !== 'object' || raw.keys === null || Array.isArray(raw.keys)) {
    throw new Error('ENCRYPTION_KEYS needs a "keys" object');
  }

  const keys: Record<number, string> = {};
  for (const [version, value] of Object.entries(raw.keys as Record<string, unknown>)) {
    if (!/^\d+$/.test(version)) throw new Error('ENCRYPTION_KEYS has a non-integer key version');
    if (typeof value !== 'string') throw new Error(`ENCRYPTION_KEYS key ${version} must be a base64 string`);
    if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) {
      throw new Error(`ENCRYPTION_KEYS key ${version} is not valid base64`);
    }
    let bytes: Uint8Array;
    try {
      bytes = fromBase64(value);
    } catch {
      throw new Error(`ENCRYPTION_KEYS key ${version} is not valid base64`);
    }
    if (bytes.length !== 32) throw new Error(`ENCRYPTION_KEYS key ${version} must be 32 bytes`);
    keys[Number(version)] = value;
  }

  if (keys[raw.current] === undefined) {
    throw new Error(`ENCRYPTION_KEYS has no key for the current version ${String(raw.current)}`);
  }
  return { current: raw.current, keys };
}

/** The text stored in a column: `"<keyVersion>.<iv>.<ciphertext>"`. */
export function packEncrypted(encrypted: Encrypted): string {
  return `${String(encrypted.keyVersion)}.${encrypted.value}`;
}

export function unpackEncrypted(text: string): Encrypted {
  const parts = text.split('.');
  if (parts.length !== 3) throw new Error('malformed encrypted value');
  const [version, iv, ciphertext] = parts as [string, string, string];
  if (!/^\d+$/.test(version) || iv.length === 0 || ciphertext.length === 0) {
    throw new Error('malformed encrypted value');
  }
  return { keyVersion: Number(version), value: `${iv}.${ciphertext}` };
}

async function aesKey(ring: KeyRing, version: number): Promise<CryptoKey> {
  const raw = ring.keys[version];
  if (raw === undefined) throw new Error(`no encryption key for version ${String(version)}`);
  const bytes = fromBase64(raw);
  if (bytes.length !== 32) throw new Error(`encryption key ${String(version)} must be 32 bytes`);
  return crypto.subtle.importKey('raw', bytes, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

export async function encrypt(ring: KeyRing, plaintext: string): Promise<Encrypted> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await aesKey(ring, ring.current);
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoder.encode(plaintext)));
  return { keyVersion: ring.current, value: `${toBase64(iv)}.${toBase64(sealed)}` };
}

/** Throws if the value was changed or the key is wrong. */
export async function decrypt(ring: KeyRing, { keyVersion, value }: Encrypted): Promise<string> {
  const [iv, sealed] = value.split('.');
  if (!iv || !sealed) throw new Error('malformed ciphertext');
  const key = await aesKey(ring, keyVersion);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(iv) }, key, fromBase64(sealed));
  return new TextDecoder().decode(plain);
}
