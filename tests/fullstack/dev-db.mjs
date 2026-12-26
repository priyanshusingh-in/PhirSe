// Persistent local dev database (spec 4.1): node dev-db.mjs up|down|migrate|seed|reset|admin
// Written in Node so it behaves the same on Windows, macOS and Linux (no `VAR=value command` shell syntax).
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const compose = fileURLToPath(new URL('./docker-compose.dev.yml', import.meta.url));
const apiDir = fileURLToPath(new URL('../../apps/api', import.meta.url));
const devVarsPath = join(apiDir, '.dev.vars');
const env = {
  ...process.env,
  DATABASE_URL: 'postgres://postgres:dev@127.0.0.1:54329/phirse',
  SUPPORT_EMAIL: process.env.SUPPORT_EMAIL ?? 'dev@example.com',
};

function run(command, args, cwd, extraEnv) {
  const result = spawnSync(command, args, { env: { ...env, ...extraEnv }, cwd, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const docker = (...args) => run('docker', ['compose', '-f', compose, ...args]);
const apiScript = (file) => run(process.execPath, [file], apiDir);

function readDevPepper() {
  let text = '';
  try {
    text = readFileSync(devVarsPath, 'utf8');
  } catch {
    console.error('Copy apps/api/.dev.vars.example to apps/api/.dev.vars first');
    process.exit(1);
  }
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    if (key === 'PASSWORD_PEPPER') return trimmed.slice(eq + 1).trim();
  }
  console.error('Copy apps/api/.dev.vars.example to apps/api/.dev.vars first');
  process.exit(1);
}

const actions = {
  up: () => docker('up', '-d', '--wait'),
  down: () => docker('down'),
  migrate: () => apiScript('src/db/migrate.ts'),
  seed: () => apiScript('src/db/seed-cli.ts'),
  admin() {
    const pepper = readDevPepper();
    run(process.execPath, ['src/admin/create-admin-cli.ts'], apiDir, { ...env, PASSWORD_PEPPER: pepper });
  },
  reset() {
    docker('down', '-v');
    actions.up();
    actions.migrate();
    actions.seed();
  },
};

const action = actions[process.argv[2]];
if (!action) {
  console.error(`usage: node dev-db.mjs ${Object.keys(actions).join('|')}`);
  process.exit(2);
}
action();
