// A few synthesised blips and a vibration. No audio files.
const KEY = 'phirse.muted';
let context: AudioContext | undefined;

export const isMuted = (): boolean => localStorage.getItem(KEY) === '1';
export const setMuted = (muted: boolean): void => {
  localStorage.setItem(KEY, muted ? '1' : '0');
};

export function blip(frequency: number, seconds = 0.12): void {
  if (typeof AudioContext === 'undefined' || isMuted()) return;
  context ??= new AudioContext();
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.frequency.value = frequency;
  gain.gain.setValueAtTime(0.08, context.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, context.currentTime + seconds);
  oscillator.connect(gain).connect(context.destination);
  oscillator.start();
  oscillator.stop(context.currentTime + seconds);
}

export function buzz(ms: number): void {
  if (!isMuted() && 'vibrate' in navigator) navigator.vibrate(ms);
}
