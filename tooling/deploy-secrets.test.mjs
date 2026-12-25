// Runs the "Set API Worker secrets" step of .github/workflows/deploy.yml against a stubbed pnpm.
// Run with: node --test tooling/deploy-secrets.test.mjs
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const here = dirname(fileURLToPath(import.meta.url));
const workflow = readFileSync(join(here, '..', '.github', 'workflows', 'deploy.yml'), 'utf8');

/** The `run:` script of the secrets step, with its indentation removed. */
function secretsScript() {
  const lines = workflow.split('\n');
  const start = lines.findIndex((line) => line.trim() === '- name: Set API Worker secrets');
  assert.notEqual(start, -1, 'the secrets step exists');
  const run = lines.findIndex((line, i) => i > start && line.trim() === 'run: |');
  const body = [];
  for (let i = run + 1; i < lines.length && !lines[i].trim().startsWith('- name:'); i += 1) body.push(lines[i]);
  const indent = Math.min(...body.filter((line) => line.trim() !== '').map((line) => line.match(/^ */)[0].length));
  return body.map((line) => line.slice(indent)).join('\n');
}

// Pass-through values for the required secrets; the Resend pair is what each test varies.
const REQUIRED = {
  GOOGLE_CLIENT_ID: 'id',
  GOOGLE_CLIENT_SECRET: 'secret',
  PASSWORD_PEPPER: 'p',
  ENCRYPTION_KEYS: 'k',
  PLAYER_HMAC_PEPPER: 'h',
  STAFF_PIN_PEPPER: 's',
};

const stubDir = mkdtempSync(join(tmpdir(), 'deploy-secrets-'));
const putLog = join(stubDir, 'puts.log');
// The stub records the secret name each `wrangler secret put` would store, and succeeds.
writeFileSync(join(stubDir, 'pnpm'), `#!/bin/sh\ncat >/dev/null\necho "$*" >> "${putLog}"\nexit 0\n`);
chmodSync(join(stubDir, 'pnpm'), 0o755);
const scriptFile = join(stubDir, 'step.sh');
writeFileSync(scriptFile, secretsScript());

function runStep(resend) {
  rmSync(putLog, { force: true });
  const env = { ...process.env, ...REQUIRED, ...resend, TARGET: 'production', PATH: `${stubDir}:${process.env.PATH}` };
  const result = spawnSync('bash', [scriptFile], { env, encoding: 'utf8' });
  const stored = existsSync(putLog) ? readFileSync(putLog, 'utf8') : '';
  return { ...result, stored };
}

test('a Resend key without its webhook secret fails the deploy, and the key is never stored', () => {
  const result = runStep({ RESEND_API_KEY: 're_key', RESEND_WEBHOOK_SECRET: '' });
  assert.notEqual(result.status, 0, result.stderr + result.stdout);
  assert.match(result.stdout + result.stderr, /RESEND_WEBHOOK_SECRET is not set/);
  assert.doesNotMatch(result.stored, /RESEND_API_KEY/);
});

test('both Resend secrets set: the deploy goes on and stores both', () => {
  const result = runStep({ RESEND_API_KEY: 're_key', RESEND_WEBHOOK_SECRET: 'whsec_x' });
  assert.equal(result.status, 0, result.stderr + result.stdout);
  assert.match(result.stored, /secret put RESEND_API_KEY/);
  assert.match(result.stored, /secret put RESEND_WEBHOOK_SECRET/);
});

test('no Resend secrets: the deploy goes on, since email is optional until it is set up', () => {
  const result = runStep({ RESEND_API_KEY: '', RESEND_WEBHOOK_SECRET: '' });
  assert.equal(result.status, 0, result.stderr + result.stdout);
});

test('a webhook secret without a key is stored when given, and nothing else is required', () => {
  const result = runStep({ RESEND_API_KEY: '', RESEND_WEBHOOK_SECRET: 'whsec_x' });
  assert.equal(result.status, 0, result.stderr + result.stdout);
});
