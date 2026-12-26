// The whole stack on throwaway ports, then the headless smoke check (spec 10.1). Run through with-db.mjs, which
// provides DATABASE_URL and removes Postgres afterwards: pnpm test:fullstack:headless
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { smoke } from './smoke.mjs';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is not set; start this through with-db.mjs');

const appDir = (name) => fileURLToPath(new URL(`../../apps/${name}`, import.meta.url));
const api = appDir('api');
// Committed, development-only values. `--env-file` makes Wrangler skip any local `.dev.vars`.
const devVars = '.dev.vars.example';
const pepper = /^PASSWORD_PEPPER=(.+)$/m.exec(readFileSync(join(api, devVars), 'utf8'))?.[1];
if (!pepper) throw new Error(`no PASSWORD_PEPPER in apps/api/${devVars}`);

const admin = { email: 'qa-admin@example.com', password: randomBytes(18).toString('base64url') };
const work = mkdtempSync(join(tmpdir(), 'phirse-stack-'));
const apiLog = join(work, 'api.log');
const previews = [];
let worker;

function run(command, cwd, { env = {}, input } = {}) {
  const result = spawnSync(command, {
    cwd,
    shell: true,
    input,
    stdio: [input === undefined ? 'ignore' : 'pipe', 'inherit', 'inherit'],
    env: { ...process.env, ...env },
  });
  if (result.status !== 0) throw new Error(`failed: ${command}`);
}

const freePort = () =>
  new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });

async function waitFor(url) {
  for (const end = Date.now() + 60_000; Date.now() < end; ) {
    if (worker.exitCode !== null) break;
    try {
      if ((await fetch(url)).ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`no answer from ${url}\n${readFileSync(apiLog, 'utf8').slice(-4000)}`);
}

async function startApi(playerOrigin, dashboardOrigin) {
  const port = await freePort();
  const log = openSync(apiLog, 'a');
  worker = spawn(
    process.execPath,
    [
      'node_modules/wrangler/bin/wrangler.js',
      'dev',
      '--ip=127.0.0.1',
      `--port=${port}`,
      `--inspector-port=${await freePort()}`,
      `--persist-to=${join(work, 'state')}`,
      `--env-file=${devVars}`,
      // The apps' real origins for this run; the committed file pins different ports. The API refuses a cookie
      // request from any other origin, so these must match the addresses the two apps are served from.
      '--var',
      `PLAYER_ORIGIN:${playerOrigin}`,
      '--var',
      `DASHBOARD_ORIGIN:${dashboardOrigin}`,
      '--show-interactive-dev-session=false',
    ],
    {
      cwd: api,
      // Its own process group outside Windows, so that workerd can be stopped with it.
      detached: process.platform !== 'win32',
      stdio: ['ignore', log, log],
      env: {
        ...process.env,
        CLOUDFLARE_HYPERDRIVE_LOCAL_CONNECTION_STRING_HYPERDRIVE: databaseUrl,
        WRANGLER_SEND_METRICS: 'false',
      },
    },
  );
  closeSync(log);
  const origin = `http://127.0.0.1:${port}`;
  await waitFor(`${origin}/health`);
  return origin;
}

/** Serve an app's production build, passing `/v1` to the API as the deployed domains will. */
async function startPreview(name, apiOrigin, origin) {
  const root = appDir(name);
  const { preview } = await import(pathToFileURL(join(root, 'node_modules/vite/dist/node/index.js')).href);
  const port = Number(new URL(origin).port);
  const server = await preview({
    root,
    configFile: false,
    logLevel: 'warn',
    preview: { host: '127.0.0.1', port, strictPort: true, proxy: { '/v1': apiOrigin } },
  });
  previews.push(server);
  return origin;
}

async function stop() {
  for (const server of previews.splice(0)) await server.close();
  if (worker && worker.exitCode === null) {
    const gone = new Promise((resolve) => worker.once('exit', resolve));
    // Only the process tree this script started.
    if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(worker.pid), '/t', '/f'], { stdio: 'ignore' });
    else process.kill(-worker.pid, 'SIGTERM');
    await gone;
  }
  rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}

for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void stop().finally(() => process.exit(1)));

try {
  run('node src/db/migrate.ts', api);
  run('node src/db/seed-cli.ts', api, { env: { SUPPORT_EMAIL: 'support@example.com' } });
  run('node src/admin/create-admin-cli.ts', api, {
    env: { PASSWORD_PEPPER: pepper },
    input: `${admin.email}\n${admin.password}\n${admin.password}\n`,
  });
  run('pnpm build', appDir('player'));
  run('pnpm build', appDir('dashboard'));

  const playerOrigin = `http://127.0.0.1:${await freePort()}`;
  const dashboardOrigin = `http://127.0.0.1:${await freePort()}`;
  const apiOrigin = await startApi(playerOrigin, dashboardOrigin);
  await smoke({
    apiOrigin,
    playerOrigin: await startPreview('player', apiOrigin, playerOrigin),
    dashboardOrigin: await startPreview('dashboard', apiOrigin, dashboardOrigin),
    admin,
  });
  console.log('full stack smoke check passed');
} catch (error) {
  console.error(error);
  // The log is in a folder stop() removes: print its end first.
  if (worker) console.error(`API log:\n${readFileSync(apiLog, 'utf8').slice(-6000)}`);
  process.exitCode = 1;
} finally {
  await stop();
}
