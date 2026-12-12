// Run a command against a throwaway Postgres (spec 10.1): node with-db.mjs <command> [args...]
// Starts postgres:16-alpine in RAM, sets DATABASE_URL for the command, and always removes the container.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error('usage: node with-db.mjs <command> [args...]');
  process.exit(2);
}

const compose = fileURLToPath(new URL('./docker-compose.test.yml', import.meta.url));
const project = `phirse_qa_${randomBytes(4).toString('hex')}`;

function freePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

const port = await freePort();
const env = { ...process.env, PG_PORT: String(port) };
const docker = (...a) => spawnSync('docker', ['compose', '-p', project, '-f', compose, ...a], { env, stdio: 'inherit' });

let code = 1;
try {
  if (docker('up', '-d', '--wait').status !== 0) throw new Error('could not start Postgres');
  const databaseUrl = `postgres://postgres:test@127.0.0.1:${port}/phirse`;
  code = await new Promise((resolve) => {
    const child = spawn([command, ...args].join(' '), { env: { ...env, DATABASE_URL: databaseUrl }, stdio: 'inherit', shell: true });
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
    child.on('exit', (c) => resolve(c ?? 1));
  });
} catch (err) {
  console.error(err.message);
} finally {
  docker('down', '-v', '--remove-orphans');
}
process.exit(code);
