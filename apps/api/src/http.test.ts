import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { networkOf, readJson } from './http';

const app = new Hono();
app.post('/echo', async (c) => c.json({ body: (await readJson(c)) ?? null }));

const post = (contentType: string | undefined, body: string) =>
  app.request('/echo', { method: 'POST', headers: contentType === undefined ? {} : { 'content-type': contentType }, body });

describe('networkOf', () => {
  it('counts an IPv6 address by its /64, however it is written, and leaves IPv4 whole', () => {
    const net = '2001:db8:0:1::/64';
    expect(networkOf('2001:db8:0:1::5')).toBe(net);
    expect(networkOf('2001:0DB8:0000:0001:aaaa:bbbb:cccc:dddd')).toBe(net);
    expect(networkOf('2001:db8::1:0:0:0:9')).toBe(net);
    expect(networkOf('2001:db8:0:2::5')).not.toBe(net);
    expect(networkOf('203.0.113.7')).toBe('203.0.113.7');
    expect(networkOf('::ffff:203.0.113.7')).toBe('::ffff:203.0.113.7');
    expect(networkOf('unknown')).toBe('unknown');
  });
});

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
