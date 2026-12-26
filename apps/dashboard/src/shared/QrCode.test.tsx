import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { render, screen } from '@testing-library/react';
import { encode } from 'uqr';
import { describe, expect, it } from 'vitest';

import { QrCode } from './QrCode';

const VALUE = 'otpauth://totp/PhirSe:a%40b.in?secret=ABC';

function listSourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return listSourceFiles(path);
    return entry.name.endsWith('.ts') || entry.name.endsWith('.tsx') ? [path] : [];
  });
}

/** Every dark square in the path `d`, as [x, y] module coordinates. */
function darkModules(d: string): Array<[number, number]> {
  return [...d.matchAll(/M(\d+) (\d+)h1v1h-1z/g)].map((match) => [
    Number(match[1]),
    Number(match[2]),
  ]);
}

describe('QrCode', () => {
  it('renders an accessible inline SVG with the quiet zone empty', () => {
    const { container } = render(<QrCode label="QR code for the authenticator app" value={VALUE} />);

    const svg = screen.getByRole('img', { name: 'QR code for the authenticator app' });
    const { size, data } = encode(VALUE, { ecc: 'M', border: 4 });
    expect(svg.getAttribute('viewBox')).toBe(`0 0 ${String(size)} ${String(size)}`);
    expect(svg.getAttribute('width')).toBe('192');
    expect(svg.getAttribute('height')).toBe('192');
    expect(svg.getAttribute('shape-rendering')).toBe('crispEdges');

    // white surface square behind the modules
    const rect = container.querySelector('rect');
    expect(rect?.getAttribute('width')).toBe(String(size));
    expect(rect?.getAttribute('class')).toContain('fill-surface');

    // dark modules match the matrix exactly, and none is in the outer 4-module ring
    const path = container.querySelector('path');
    expect(path?.getAttribute('class')).toContain('fill-black');
    const modules = darkModules(path?.getAttribute('d') ?? '');
    const expected: Array<[number, number]> = [];
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        if (data[y]?.[x] === true) expected.push([x, y]);
      }
    }
    expect(modules).toEqual(expected);
    for (const [x, y] of modules) {
      expect(x >= 4 && x < size - 4 && y >= 4 && y < size - 4).toBe(true);
    }
  });

  it('draws differently for a different value', () => {
    const first = render(<QrCode label="a" value={VALUE} />);
    const firstD = first.container.querySelector('path')?.getAttribute('d');
    first.unmount();
    const second = render(<QrCode label="a" value="otpauth://totp/PhirSe:b%40b.in?secret=DEF" />);
    const secondD = second.container.querySelector('path')?.getAttribute('d');
    expect(firstD).not.toBe(secondD);
  });

  it('no source file under src/ injects raw HTML', () => {
    const srcRoot = join(process.cwd(), 'src');
    const banned = ['dangerouslySet' + 'InnerHTML', 'inner' + 'HTML'];
    const offenders = listSourceFiles(srcRoot).filter((file) => {
      const source = readFileSync(file, 'utf8');
      return banned.some((needle) => source.includes(needle));
    });
    expect(offenders).toEqual([]);
  });
});
