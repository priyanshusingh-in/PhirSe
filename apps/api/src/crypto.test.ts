import { createHmac, randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { decrypt, encrypt, otpHash, passwordPrehash, phoneHmac, safeEqual, sha256Hex, staffPinHash, type KeyRing } from './crypto';

const key = () => randomBytes(32).toString('base64');
const ring: KeyRing = { current: 2, keys: { 1: key(), 2: key() } };

describe('peppered hashes', () => {
  it('match an independent HMAC implementation', async () => {
    const sha256 = (secret: string, message: string) => createHmac('sha256', secret).update(message).digest('hex');
    expect(await phoneHmac('pepper', '+919876543210')).toBe(sha256('pepper', '+919876543210'));
    expect(await staffPinHash('pepper', 'tenant-1', '1234')).toBe(sha256('pepper', 'tenant-11234'));
    expect(await otpHash('pepper', 'tenant-1', 'abc', '4821')).toBe(sha256('pepper', 'tenant-1abc4821'));
    expect(await otpHash('pepper', null, 'abc', '4821')).toBe(sha256('pepper', 'abc4821'));
    expect(await passwordPrehash('pepper', 'hunter2')).toBe(createHmac('sha384', 'pepper').update('hunter2').digest('base64'));
  });

  it('change with the pepper and with each input', async () => {
    expect(await phoneHmac('a', '+911')).not.toBe(await phoneHmac('b', '+911'));
    expect(await otpHash('p', 't', 'x', '1111')).not.toBe(await otpHash('p', 't', 'x', '1112'));
    expect(await otpHash('p', 't1', 'x', '1111')).not.toBe(await otpHash('p', 't2', 'x', '1111'));
  });

  it('keeps the pre-hash under the bcrypt 72 byte limit', async () => {
    expect((await passwordPrehash('p', 'x'.repeat(500))).length).toBeLessThanOrEqual(72);
  });

  it('compares in a way that handles unequal lengths', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});

describe('sha256Hex', () => {
  const nodeHash = (text: string) => createHash('sha256').update(text).digest('hex');

  it('matches Node for empty, short and long input', async () => {
    expect(await sha256Hex('')).toBe(nodeHash(''));
    expect(await sha256Hex('abc')).toBe(nodeHash('abc'));
    const long = 'x'.repeat(1000);
    expect(await sha256Hex(long)).toBe(nodeHash(long));
  });

  it('output is 64 lowercase hex characters', async () => {
    const hash = await sha256Hex('abc');
    expect(hash.length).toBe(64);
    expect(/^[0-9a-f]{64}$/.test(hash)).toBe(true);
  });
});

describe('AES-256-GCM', () => {
  it('round-trips with the current key version', async () => {
    const sealed = await encrypt(ring, '+919876543210');
    expect(sealed.keyVersion).toBe(2);
    expect(sealed.value).not.toContain('9876543210');
    expect(await decrypt(ring, sealed)).toBe('+919876543210');
  });

  it('uses a new IV each time', async () => {
    expect((await encrypt(ring, 'same')).value).not.toBe((await encrypt(ring, 'same')).value);
  });

  it('still reads data written under an older key version', async () => {
    const old = await encrypt({ ...ring, current: 1 }, 'secret');
    expect(old.keyVersion).toBe(1);
    expect(await decrypt(ring, old)).toBe('secret');
  });

  it('refuses tampered data, a wrong version and a bad key', async () => {
    const sealed = await encrypt(ring, 'secret');
    const [iv, ct] = sealed.value.split('.') as [string, string];
    const flipped = ct.startsWith('A') ? 'B' + ct.slice(1) : 'A' + ct.slice(1);
    await expect(decrypt(ring, { ...sealed, value: `${iv}.${flipped}` })).rejects.toThrow();
    await expect(decrypt(ring, { ...sealed, keyVersion: 1 })).rejects.toThrow();
    await expect(decrypt(ring, { ...sealed, keyVersion: 9 })).rejects.toThrow(/no encryption key/);
    await expect(encrypt({ current: 1, keys: { 1: btoa('short') } }, 'x')).rejects.toThrow(/32 bytes/);
  });
});
