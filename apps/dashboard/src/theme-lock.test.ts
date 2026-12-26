import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';

import { compile } from 'tailwindcss';
import { describe, expect, it } from 'vitest';

const dashboardRoot = process.cwd();
const srcRoot = join(dashboardRoot, 'src');
const require = createRequire(join(dashboardRoot, 'package.json'));

function loadStylesheet(id: string, base: string) {
  const path =
    id.startsWith('.') || id.startsWith('/')
      ? resolve(base, id)
      : require.resolve(`${id}/index.css`);
  return Promise.resolve({ path, base: dirname(path), content: readFileSync(path, 'utf8') });
}

async function buildCss(candidates: string[]): Promise<string> {
  const css = readFileSync(join(srcRoot, 'styles.css'), 'utf8');
  const compiler = await compile(css, { base: dashboardRoot, loadStylesheet });
  return compiler.build(candidates);
}

function listTsxFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      return listTsxFiles(path);
    }
    return entry.name.endsWith('.tsx') ? [path] : [];
  });
}

describe('theme lock', () => {
  it('builds PhirSe colour utilities and no default Tailwind colour', async () => {
    const output = await buildCss([
      'bg-brand',
      'text-ink-muted',
      'bg-indigo-500',
      'bg-slate-950',
      'text-purple-600',
    ]);

    expect(output).toContain('.bg-brand');
    expect(output).toContain('.text-ink-muted');
    expect(output).not.toContain('bg-indigo-500');
    expect(output).not.toContain('bg-slate-950');
    expect(output).not.toContain('text-purple-600');
    expect(output).not.toContain('--color-indigo');
    expect(output).not.toContain('--color-slate');
  });

  it('has no arbitrary colours in className or style attributes', () => {
    const classNamePattern = /className\s*=\s*(?:"[^"]*"|'[^']*'|\{(?:[^{}]|\{[^{}]*\})*\})/gs;
    const stylePattern = /style\s*=\s*\{\{[^}]*\}\}/gs;
    const hexColour = /(?:\[#|#)[0-9a-fA-F]{3,8}\b/;

    const offenders = listTsxFiles(srcRoot).filter((file) => {
      const source = readFileSync(file, 'utf8');
      const values = [
        ...(source.match(classNamePattern) ?? []),
        ...(source.match(stylePattern) ?? []),
      ];
      return values.some((value) => hexColour.test(value));
    });

    expect(offenders).toEqual([]);
  });
});
