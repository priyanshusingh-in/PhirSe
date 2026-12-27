import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SETTLE_MS, type GameOptions } from '@phirse/shared';
import { goalLine, perfectPour, pourWord } from './perfect-pour';

describe('pourWord', () => {
  it('names a cup by its score', () => {
    const words = [100, 95, 94, 80, 79, 50, 49, 0].map((score) => pourWord(0.7, score, 'en'));

    expect(words).toEqual(['Perfect', 'Perfect', 'Great', 'Great', 'Good', 'Good', 'Missed', 'Missed']);
  });

  it('says overflow before anything about the score', () => {
    expect(pourWord(1.01, 0, 'en')).toBe('Overflow');
    expect(pourWord(1.01, 100, 'hi')).toBe('छलक गया');
  });
});

describe('goalLine', () => {
  it('gives the average to reach, in both languages', () => {
    expect([70, 80, 88].map((score) => goalLine(score, 'en'))).toEqual([
      'Average 70 or more to win',
      'Average 80 or more to win',
      'Average 88 or more to win',
    ]);
    expect(goalLine(80, 'hi')).toBe('जीतने के लिए औसत 80 या ज़्यादा');
  });
});

describe('a round', () => {
  let host: HTMLDivElement;
  let canvas: HTMLCanvasElement;
  const onFinish = vi.fn<GameOptions['onFinish']>();

  const start = () => {
    const handle = perfectPour.mount(host, {
      seed: 'a1b2c3d4',
      config: { difficulty: 'normal' },
      accent: '#8b5a2b',
      muted: true,
      language: 'en',
      onFinish,
    });
    canvas = host.querySelector('canvas') as HTMLCanvasElement;
    return handle;
  };
  const space = (type: 'keydown' | 'keyup') => canvas.dispatchEvent(new KeyboardEvent(type, { code: 'Space' }));
  const pour = (holdMs: number) => {
    space('keydown');
    vi.advanceTimersByTime(holdMs);
    space('keyup');
  };

  beforeEach(() => {
    vi.useFakeTimers();
    onFinish.mockReset();
    // jsdom has no canvas.
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
    host = document.createElement('div');
    document.body.replaceChildren(host);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('finishes once, after three cups', () => {
    start();
    for (let cup = 0; cup < 3; cup += 1) {
      pour(1500);
      vi.advanceTimersByTime(SETTLE_MS + 100);
    }
    vi.advanceTimersByTime(5000);

    expect(onFinish).toHaveBeenCalledTimes(1);
    expect(onFinish.mock.calls[0]?.[0]).toMatchObject({ pours: [{ holdMs: 1500 }, { holdMs: 1500 }, { holdMs: 1500 }] });
  });

  it('says the word and the points after a release', () => {
    start();
    pour(5900);

    expect(host.querySelector('[role="status"]')?.textContent).toBe('Overflow, 0 points');
  });

  it('ignores a press inside the settle pause', () => {
    start();
    pour(1000);
    vi.advanceTimersByTime(100);
    pour(300);
    vi.advanceTimersByTime(SETTLE_MS);

    expect(host.querySelector('[role="status"]')?.textContent).toContain('Cup 2 of 3');
  });

  it('shows the average after the second cup', () => {
    start();
    pour(5900);
    expect(host.querySelector('.game-goal')?.textContent).toBe('Average 80 or more to win');
    vi.advanceTimersByTime(SETTLE_MS + 100);
    pour(5900);

    expect(host.querySelector('.game-goal')?.textContent).toContain('Average so far: 0');
  });

  it('never finishes once destroyed mid-hold', () => {
    const handle = start();
    for (let cup = 0; cup < 2; cup += 1) {
      pour(1000);
      vi.advanceTimersByTime(SETTLE_MS + 100);
    }
    space('keydown');
    const held = canvas;
    handle.destroy();
    held.dispatchEvent(new KeyboardEvent('keyup', { code: 'Space' }));
    vi.advanceTimersByTime(10_000);

    expect(onFinish).not.toHaveBeenCalled();
  });
});
