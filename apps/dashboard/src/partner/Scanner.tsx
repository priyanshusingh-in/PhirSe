import { useEffect, useRef } from 'react';
import jsQR from 'jsqr';

/** Rear camera QR reader. It hands back the text it reads and never opens it. */
export default function Scanner({ onText, onUnavailable }: { onText: (text: string) => void; onUnavailable: () => void }) {
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | undefined;
    let timer: number | undefined;
    const canvas = document.createElement('canvas');

    const read = () => {
      const source = video.current;
      if (stopped || !source) return;
      if (source.videoWidth > 0) {
        canvas.width = source.videoWidth;
        canvas.height = source.videoHeight;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        context?.drawImage(source, 0, 0);
        const frame = context?.getImageData(0, 0, canvas.width, canvas.height);
        const found = frame ? jsQR(frame.data, frame.width, frame.height) : null;
        if (found) {
          onText(found.data);
          return;
        }
      }
      timer = window.setTimeout(read, 200);
    };

    async function start() {
      const media = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
      if (stopped || !video.current) {
        media.getTracks().forEach((track) => { track.stop(); });
        return;
      }
      stream = media;
      video.current.srcObject = media;
      await video.current.play();
      read();
    }

    start().catch(() => {
      if (!stopped) onUnavailable();
    });

    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => { track.stop(); });
    };
  }, [onText, onUnavailable]);

  return <video aria-label="Camera" className="mt-4 w-full rounded-md border border-border" muted playsInline ref={video} />;
}
