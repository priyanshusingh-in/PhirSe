// One small vendor call per connection test (API-10 part 2). The hosts are fixed constants: no URL
// ever comes from a request or the database. Vendor text is never passed on or logged.
import type { IntegrationTestResult } from '@phirse/shared';

const SARVAM_URL = 'https://api.sarvam.ai/v2/chat/completions';
const RAZORPAY_URL = 'https://api.razorpay.com/v1/orders?count=1';
const TIMEOUT_MS = 8_000;

const UNEXPECTED: IntegrationTestResult = { ok: false, reason: 'UNEXPECTED_RESPONSE' };
const UNREACHABLE: IntegrationTestResult = { ok: false, reason: 'UNREACHABLE' };

type Sent = { kind: 'response'; response: Response } | { kind: 'failure'; result: IntegrationTestResult };

/** Exactly one request: an 8 second timeout, no redirects, no retries, never throws. */
async function send(url: string, init: RequestInit): Promise<Sent> {
  try {
    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'manual' });
    return { kind: 'response', response };
  } catch {
    return { kind: 'failure', result: UNREACHABLE };
  }
}

/** Statuses that mean the same thing for both vendors. Anything else is left to the caller. */
function statusFailure(status: number): IntegrationTestResult | null {
  if (status === 401 || status === 403) return { ok: false, reason: 'REJECTED_KEY' };
  if (status === 429) return { ok: false, reason: 'VENDOR_LIMIT' };
  return null;
}

async function readJsonObject(response: Response): Promise<Record<string, unknown> | null> {
  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
  return parsed as Record<string, unknown>;
}

/** Sarvam V2 chat completions; `sarvam-105b` also wants `reasoning_effort: 'none'`. */
export async function testSarvam(apiKey: string, model: string): Promise<IntegrationTestResult> {
  const body: Record<string, unknown> = {
    model,
    messages: [{ role: 'user', content: 'Reply with the word ok.' }],
    max_tokens: 16,
  };
  if (model === 'sarvam-105b') body.reasoning_effort = 'none';

  const sent = await send(SARVAM_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'api-subscription-key': apiKey },
    body: JSON.stringify(body),
  });
  if (sent.kind === 'failure') return sent.result;

  const { response } = sent;
  const mapped = statusFailure(response.status);
  if (mapped !== null) return mapped;
  if (response.status !== 200) return UNEXPECTED;

  const parsed = await readJsonObject(response);
  if (parsed === null) return UNEXPECTED;
  const choices = parsed.choices;
  if (!Array.isArray(choices) || choices.length === 0) return UNEXPECTED;
  return { ok: true };
}

/** Razorpay: read one order with HTTP Basic auth. It never creates or changes anything. */
export async function testRazorpay(keyId: string, keySecret: string): Promise<IntegrationTestResult> {
  let credentials: string;
  try {
    credentials = btoa(`${keyId}:${keySecret}`);
  } catch {
    // A non-ASCII saved value cannot be sent through btoa; nothing was called.
    return UNEXPECTED;
  }

  const sent = await send(RAZORPAY_URL, {
    method: 'GET',
    headers: { authorization: `Basic ${credentials}` },
  });
  if (sent.kind === 'failure') return sent.result;

  const { response } = sent;
  const mapped = statusFailure(response.status);
  if (mapped !== null) return mapped;
  if (response.status !== 200) return UNEXPECTED;

  if ((await readJsonObject(response)) === null) return UNEXPECTED;
  return { ok: true };
}
