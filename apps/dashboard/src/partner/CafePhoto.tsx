import { useState, type ChangeEvent } from 'react';
import { CAFE_IMAGE_MAX_BYTES, ownerCafeSchema } from '@phirse/shared';

import { cardClass, errorClass, headingClass, hintClass, labelClass, statusClass } from '../shared/ui';
import { errorText, ownerRequest, useOwner } from './api';

const MAX_SIDE = 1024;

/**
 * Draw the photo on a canvas and save it again: smaller, and without the camera's location data. The quality steps
 * down until it fits.
 */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('no canvas');
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  for (const quality of [0.85, 0.7, 0.55, 0.4]) {
    const blob = await new Promise<Blob | null>((resolve) => { canvas.toBlob(resolve, 'image/jpeg', quality); });
    if (blob && blob.size <= CAFE_IMAGE_MAX_BYTES) return blob;
  }
  throw new Error('photo too large');
}

export function CafePhoto() {
  const { cafe, setCafe } = useOwner();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function upload(event: ChangeEvent<HTMLInputElement>) {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    setError('');
    setMessage('');
    setBusy(true);
    try {
      let photo: Blob;
      try {
        photo = await shrink(file);
      } catch {
        setError('That file could not be read as a photo. Try a JPEG or PNG.');
        return;
      }
      setCafe(await ownerRequest('/tenant/image', { method: 'PUT', body: photo }, ownerCafeSchema));
      setMessage('Photo saved.');
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      input.value = '';
      setBusy(false);
    }
  }

  return (
    <section aria-label="Cafe photo" className={`mt-4 ${cardClass}`}>
      <h2 className={headingClass}>Photo</h2>
      <p className={hintClass}>A logo or a picture of your cafe, shown to players and in the cafe list.</p>
      {cafe.imagePath !== null && (
        <img alt={cafe.name} className="mt-3 max-h-48 rounded-md" src={`${import.meta.env.VITE_API_URL ?? ''}${cafe.imagePath}`} />
      )}
      <label className={`mt-3 ${labelClass}`} htmlFor="photo">Choose a photo</label>
      <input accept="image/jpeg,image/png,image/webp" className="mt-1" disabled={busy} id="photo" onChange={(event) => void upload(event)} type="file" />
      {error !== '' && <p className={errorClass} role="alert">{error}</p>}
      {message !== '' && <p className={statusClass} role="status">{message}</p>}
    </section>
  );
}
