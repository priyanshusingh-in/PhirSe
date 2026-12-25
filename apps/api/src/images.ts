// Cafe photos (spec 8.5): stored in R2 and served through the API. The type is read from the bytes, never believed.
import { CAFE_IMAGE_MAX_BYTES } from '@phirse/shared';
import { AppError } from './errors';

const startsWith = (bytes: Uint8Array, signature: number[], at = 0) =>
  signature.every((byte, index) => bytes[at + index] === byte);

/** JPEG, PNG or WebP. Anything else, SVG included, is refused. */
export function imageType(bytes: Uint8Array): string {
  if (bytes.length > CAFE_IMAGE_MAX_BYTES) throw new AppError('VALIDATION_ERROR', 'The photo is larger than 300 KB');
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  // "RIFF" + size + "WEBP"
  if (startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) && startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  throw new AppError('VALIDATION_ERROR', 'Use a JPEG, PNG or WebP photo');
}

/** Where the object is stored, and the public path for it. A new upload gets a new id, so both can be cached. */
export const objectKey = (imageId: string) => `cafes/${imageId}`;
export const imagePath = (imageKey: string | null): string | null =>
  imageKey === null ? null : `/v1/images/${imageKey.slice('cafes/'.length)}`;
