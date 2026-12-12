// Persistent local dev database (spec 4.1): node dev-db.mjs up|down|migrate|seed|reset
// Written in Node so it behaves the same on Windows, macOS and Linux (no `VAR=value command` shell syntax).
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const compose = fileURLToPath(new URL('./docker-compose.dev.yml', import.meta.url));
const apiDir = fileURLToPath(new URL('../../apps/api', import.meta.url));
const env = {
  ...process.env,
  DATABASE_URL: 'postgres://postgres:dev@127.0.0.1:54329/phirse',
  SUPPORT_EMAIL: process.env.SUPPORT_EMAIL ?? 'dev@example.com',
};

function run(command, args, cwd) {
  const result = spawnSync(command, args, { env, cwd, stdio: 'inherit' });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const docker = (...args) => run('docker', ['compose', '-f', compose, ...args]);
const apiScript = (file) => run(process.execPath, [file], apiDir);

const actions = {
  up: () => docker('up', '-d', '--wait'),
  down: () => docker('down'),
  migrate: () => apiScript('src/db/migrate.ts'),
  seed: () => apiScript('src/db/seed-cli.ts'),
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
