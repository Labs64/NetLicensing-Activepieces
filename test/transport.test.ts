import { afterEach, describe, expect, it, vi } from 'vitest';
import { executeOperation } from '../src/lib/api/netlicensing';
import { http } from '../src/lib/api/https';
import { baseUrlOf, createSend, DEFAULT_BASE_URL } from '../src/lib/api/transport';
import { netLicensingAuth } from '../src/lib/auth';
import { error, fakeFetch } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const send = () => createSend({ apiKey: 'k' }, async () => undefined);
const get = (params = {}) =>
  executeOperation(send(), 'product', 'get', { number: 'P', ...params });

describe('base URL', () => {
  it('defaults, and drops trailing slashes', () => {
    expect(baseUrlOf({})).toBe(DEFAULT_BASE_URL);
    expect(baseUrlOf({ baseUrl: ' https://x.example/rest// ' })).toBe('https://x.example/rest');
  });

  it('refuses http unless allowed, and anything else', () => {
    expect(() => baseUrlOf({ baseUrl: 'http://x.example' })).toThrow('unencrypted');
    expect(baseUrlOf({ baseUrl: 'http://x.example', allowHttp: true })).toBe('http://x.example');
    expect(() => baseUrlOf({ baseUrl: 'ftp://x.example', allowHttp: true })).toThrow('https://');
    expect(() => baseUrlOf({ baseUrl: 'x.example' })).toThrow('not a valid URL');
  });
});

describe('retries', () => {
  it('repeats a 429 for POST too', async () => {
    const sent = fakeFetch({ status: 429, headers: { 'retry-after': '1' } }, {});
    await executeOperation(send(), 'product', 'update', { number: 'P' });
    expect(sent).toHaveLength(2);
  });

  it('repeats a gateway error for GET only', async () => {
    const sent = fakeFetch({ status: 503 }, {});
    await get();
    expect(sent).toHaveLength(2);

    const posted = fakeFetch({ status: 503 });
    await expect(executeOperation(send(), 'product', 'update', { number: 'P' })).rejects.toThrow('503');
    expect(posted).toHaveLength(1);
  });

  it('never repeats sending an e-mail after a gateway error', async () => {
    const sent = fakeFetch({ status: 502 });
    await expect(
      executeOperation(send(), 'transaction', 'sendOrderConfirmation', { number: 'T' }),
    ).rejects.toThrow();
    expect(sent).toHaveLength(1);
  });

  it('leaves a long wait to the flow', async () => {
    const sent = fakeFetch({ status: 429, headers: { 'retry-after': '3600' } });
    await expect(get()).rejects.toThrow('Retry after 3600 seconds');
    expect(sent).toHaveLength(1);
  });

  describe('with Retry-After as a date', () => {
    const now = new Date('2026-10-21T07:00:00Z');
    afterEach(() => vi.useRealTimers());
    const at = (seconds: number) => new Date(now.getTime() + seconds * 1000).toUTCString();

    it('waits for a date that is near, then repeats', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(now);
      const sent = fakeFetch({ status: 429, headers: { 'retry-after': at(2) } }, {});
      await get();
      expect(sent).toHaveLength(2);
    });

    it('leaves a date that is far to the flow, and says how many seconds', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(now);
      const sent = fakeFetch({ status: 429, headers: { 'retry-after': at(3600) } });
      await expect(get()).rejects.toThrow('Retry after 3600 seconds');
      expect(sent).toHaveLength(1);
    });

    it('treats a value that is neither as no hint', async () => {
      fakeFetch({ status: 429, headers: { 'retry-after': 'soon' } }, {});
      await get();
      fakeFetch({ status: 429, headers: { 'retry-after': 'soon' } });
      await expect(get()).rejects.toThrow('Too many requests in a short time. Retry later');
    });
  });

  it('explains a network failure without the API key', async () => {
    vi.spyOn(http, 'fetch').mockRejectedValue(new Error('getaddrinfo ENOTFOUND'));
    await expect(get()).rejects.toThrow('Could not reach NetLicensing: getaddrinfo ENOTFOUND');
  });
});

describe('errors', () => {
  it.each([
    [401, error('Bad credentials'), 'Bad credentials. Check the API key'],
    [403, error('Forbidden'), 'role of the API key'],
    [403, '<html></html>', 'blocked before it reached the API'],
    [400, error('Product not found'), 'Check that the number entered exists'],
  ])('HTTP %i', async (status, body, message) => {
    fakeFetch({ status, body });
    await expect(get()).rejects.toThrow(message);
  });

  it('accepts an empty 204 on delete', async () => {
    fakeFetch({ status: 204 });
    expect(await executeOperation(send(), 'token', 'delete', { number: 'T' })).toEqual({
      deleted: true,
    });
  });
});

describe('connection check', () => {
  const validate = () =>
    netLicensingAuth.validate!({ auth: { apiKey: 'k' } as never, server: {} as never });

  it('lists one page of products', async () => {
    const sent = fakeFetch({});
    expect(await validate()).toEqual({ valid: true });
    expect(sent[0].path).toBe('product');
  });

  it('reports why it failed', async () => {
    fakeFetch({ status: 401, body: error('Bad credentials') });
    expect(await validate()).toMatchObject({ valid: false, error: expect.stringContaining('API key') });
  });
});

describe('a successful answer', () => {
  it.each([
    ['a web page', '<html>Sign in</html>'],
    ['other JSON', { ok: true }],
    ['nothing', ''],
  ])('that is %s is not a success', async (_what, body) => {
    fakeFetch({ body });
    await expect(executeOperation(send(), 'product', 'delete', { number: 'P' })).rejects.toThrow(
      'not from NetLicensing',
    );
  });
});

describe('a 404 that is not from the API', () => {
  it('points at the Base URL, not at a number', async () => {
    fakeFetch({ status: 404, body: '<html></html>' });
    await expect(get()).rejects.toThrow(/Check the Base URL/);
    await expect(get()).rejects.not.toThrow(/number/);
  });
});
