// Run a command against a throwaway Postgres (spec 10.1): node with-db.mjs <command> [args...]
// Starts postgres:16-alpine in RAM, sets DATABASE_URL for the command, and always removes the container.
// With a remote Docker host over SSH (docker context or DOCKER_HOST), the port is reached through a tunnel.
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { connect, createServer } from 'node:net';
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

const connects = () =>
  new Promise((resolve) => {
    const socket = connect(port, '127.0.0.1');
    socket.once('connect', () => {
      socket.end();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
  });

/** Postgres listens on the Docker host's loopback. When that is another machine, forward the port to this one. */
async function openTunnel() {
  if (await connects()) return undefined;
  const format = '{{.Endpoints.docker.Host}}';
  const host =
    process.env.DOCKER_HOST ??
    spawnSync('docker', ['context', 'inspect', '--format', format], { env, encoding: 'utf8' }).stdout.trim();
  if (!host.startsWith('ssh://')) throw new Error(`port ${port} is not reachable on Docker host ${host}`);
  const forward = `127.0.0.1:${port}:127.0.0.1:${port}`;
  const ssh = spawn('ssh', ['-N', '-o', 'BatchMode=yes', '-o', 'ExitOnForwardFailure=yes', '-L', forward, host], {
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  for (let attempt = 0; attempt < 150 && ssh.exitCode === null; attempt += 1) {
    if (await connects()) return ssh;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  ssh.kill();
  throw new Error(`could not open an SSH tunnel to ${host}`);
}

let code = 1;
let tunnel;
try {
  if (docker('up', '-d', '--wait').status !== 0) throw new Error('could not start Postgres');
  tunnel = await openTunnel();
  const databaseUrl = `postgres://postgres:test@127.0.0.1:${port}/phirse`;
  code = await new Promise((resolve) => {
    const child = spawn([command, ...args].join(' '), { env: { ...env, DATABASE_URL: databaseUrl }, stdio: 'inherit', shell: true });
    for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal));
    child.on('exit', (c) => resolve(c ?? 1));
  });
} catch (err) {
  console.error(err.message);
} finally {
  tunnel?.kill();
  docker('down', '-v', '--remove-orphans');
}
process.exit(code);
