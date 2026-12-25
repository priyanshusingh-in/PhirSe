import { describe, expect, it } from 'vitest';
import { imagePath, imageType } from './images';

const bytes = (...values: number[]) => new Uint8Array(values);
const text = (value: string) => new TextEncoder().encode(value);

describe('cafe photos', () => {
  it('reads the type from the first bytes and refuses anything else', () => {
    expect(imageType(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('image/jpeg');
    expect(imageType(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0))).toBe('image/png');
    expect(imageType(text('RIFF0000WEBPVP8 '))).toBe('image/webp');
    expect(() => imageType(text('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toThrow(/JPEG/);
    expect(() => imageType(text('RIFF0000WAVE'))).toThrow(/JPEG/);
    expect(() => imageType(new Uint8Array(300 * 1024 + 1))).toThrow(/300 KB/);
  });

  it('builds the public path from the stored key', () => {
    expect(imagePath('cafes/abc')).toBe('/v1/images/abc');
    expect(imagePath(null)).toBeNull();
  });
});
