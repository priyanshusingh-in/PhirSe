import { adminLoginResponseSchema } from '@phirse/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AdminApiError, adminRequest } from './api';

const validBody = {
  admin: { id: '123e4567-e89b-42d3-a456-426614174000', email: 'admin@example.com' },
};

function jsonResponse(body: unknown, status = 200, headers?: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...headers },
  });
}

function urlOf(input: string | URL | Request): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function bodyText(body: BodyInit | null | undefined): string {
  return typeof body === 'string' ? body : '';
}

function stubFetch(impl: () => Response | Promise<Response>) {
  const fetchMock = vi.fn<typeof fetch>();
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockImplementation(() => Promise.resolve(impl()));
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('adminRequest', () => {
  it('sends the method, credentials, headers and JSON body exactly', async () => {
    const fetchMock = stubFetch(() => jsonResponse(validBody));

    const result = await adminRequest(
      '/auth/login',
      { method: 'POST', body: { email: 'a@b.in', password: 'pw' } },
      adminLoginResponseSchema,
    );

    expect(result).toEqual(validBody);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [input, init] = fetchMock.mock.calls[0] ?? [];
    expect(urlOf(input ?? '')).toBe('/v1/admin/auth/login');
    expect(init?.method).toBe('POST');
    expect(init?.credentials).toBe('include');
    expect(init?.headers).toEqual({ accept: 'application/json', 'content-type': 'application/json' });
    expect(bodyText(init?.body)).toBe('{"email":"a@b.in","password":"pw"}');
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it('sends a GET without a body or content-type by default', async () => {
    const fetchMock = stubFetch(() => jsonResponse(validBody));

    await adminRequest('/auth/me', {}, adminLoginResponseSchema);

    const [, init] = fetchMock.mock.calls[0] ?? [];
    expect(init?.method).toBe('GET');
    expect(init?.headers).toEqual({ accept: 'application/json' });
    expect(init?.body).toBeNull();
  });

  it('turns a 2xx body that does not match the schema into NETWORK', async () => {
    stubFetch(() => jsonResponse({ nope: true }));

    const error = await adminRequest('/auth/me', {}, adminLoginResponseSchema).catch(
      (error_: unknown) => error_,
    );

    expect(error).toBeInstanceOf(AdminApiError);
    expect((error as AdminApiError).code).toBe('NETWORK');
    expect((error as AdminApiError).status).toBe(200);
  });

  it('parses a non-2xx body into AdminApiError with code, status and Retry-After', async () => {
    stubFetch(() =>
      jsonResponse({ code: 'RATE_LIMITED', message: 'Too many attempts. Try again later.' }, 429, {
        'Retry-After': '896',
      }),
    );

    const error = await adminRequest('/auth/login', { method: 'POST', body: {} }, adminLoginResponseSchema).catch(
      (error_: unknown) => error_,
    );

    expect(error).toBeInstanceOf(AdminApiError);
    const apiError = error as AdminApiError;
    expect(apiError.code).toBe('RATE_LIMITED');
    expect(apiError.status).toBe(429);
    expect(apiError.message).toBe('Too many attempts. Try again later.');
    expect(apiError.retryAfterSeconds).toBe(896);
  });

  it('leaves retryAfterSeconds undefined when the Retry-After header is missing', async () => {
    stubFetch(() => jsonResponse({ code: 'INVALID_CREDENTIALS', message: 'wrong' }, 401));

    const error = await adminRequest('/auth/login', { method: 'POST', body: {} }, adminLoginResponseSchema).catch(
      (error_: unknown) => error_,
    );

    expect((error as AdminApiError).code).toBe('INVALID_CREDENTIALS');
    expect((error as AdminApiError).retryAfterSeconds).toBeUndefined();
  });

  it('keeps a generic code when the error body is not the error contract', async () => {
    stubFetch(() => new Response('not json', { status: 502 }));

    const error = await adminRequest('/auth/me', {}, adminLoginResponseSchema).catch(
      (error_: unknown) => error_,
    );

    expect((error as AdminApiError).code).toBe('UNKNOWN');
    expect((error as AdminApiError).status).toBe(502);
  });

  it('turns a rejected fetch into NETWORK', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));

    const error = await adminRequest('/auth/me', {}, adminLoginResponseSchema).catch(
      (error_: unknown) => error_,
    );

    expect((error as AdminApiError).code).toBe('NETWORK');
    expect((error as AdminApiError).status).toBe(0);
  });

  it('turns a timeout into NETWORK', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal('fetch', fetchMock);
    fetchMock.mockRejectedValue(new DOMException('The operation timed out', 'TimeoutError'));

    const error = await adminRequest('/auth/me', {}, adminLoginResponseSchema).catch(
      (error_: unknown) => error_,
    );

    expect((error as AdminApiError).code).toBe('NETWORK');
  });
});
