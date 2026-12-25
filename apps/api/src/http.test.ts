import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { readJson } from './http';

const app = new Hono();
app.post('/echo', async (c) => c.json({ body: (await readJson(c)) ?? null }));

const post = (contentType: string | undefined, body: string) =>
  app.request('/echo', { method: 'POST', headers: contentType === undefined ? {} : { 'content-type': contentType }, body });

describe('readJson', () => {
  it('reads a body sent as application/json, with or without a charset', async () => {
    expect(await (await post('application/json', '{"a":1}')).json()).toEqual({ body: { a: 1 } });
    expect(await (await post('application/json; charset=utf-8', '{"a":1}')).json()).toEqual({ body: { a: 1 } });
  });

  it('ignores a JSON-looking body sent as text/plain or as a form, so a cross-site form cannot reach a JSON route', async () => {
    expect(await (await post('text/plain', '{"a":1}')).json()).toEqual({ body: null });
    expect(await (await post('application/x-www-form-urlencoded', 'a=1')).json()).toEqual({ body: null });
    expect(await (await post(undefined, '{"a":1}')).json()).toEqual({ body: null });
  });

  it('ignores a body that does not parse, and does not match application/jsonx', async () => {
    expect(await (await post('application/json', '{nope')).json()).toEqual({ body: null });
    expect(await (await post('application/jsonx', '{"a":1}')).json()).toEqual({ body: null });
  });
});
