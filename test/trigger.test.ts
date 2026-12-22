import { afterEach, describe, expect, it, vi } from 'vitest';
import { netlicensing } from '../src';
import { loadOptions } from '../src/lib/common/dropdowns';
import { createSend } from '../src/lib/api/transport';
import { readDelivery, STORE_KEY, TEST_STORE_KEY } from '../src/lib/triggers/event';
import { AUTH, error, fakeFetch, item, items } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const trigger = netlicensing.triggers()['netlicensing_event'];

const LIVE_URL = 'https://ap.example/api/v1/webhooks/flow1';
const TEST_URL = `${LIVE_URL}/test`;

function context(stored?: unknown, webhookUrl = LIVE_URL, test?: unknown) {
  const entries = new Map<string, unknown>([
    ...(stored ? [[STORE_KEY, stored] as [string, unknown]] : []),
    ...(test ? [[TEST_STORE_KEY, test] as [string, unknown]] : []),
  ]);
  return {
    entries,
    value: {
      auth: AUTH,
      propsValue: { events: ['LICENSE_CREATED'] },
      flows: { current: { id: 'flow1' } },
      webhookUrl,
      store: {
        get: async (key: string) => entries.get(key) ?? null,
        put: async (key: string, value: unknown) => entries.set(key, value),
        delete: async (key: string) => void entries.delete(key),
      },
    } as never,
  };
}

const created = items([item('Notification', { number: 'N1' })]);

describe('registration', () => {
  it('creates a notification with a secret endpoint and remembers it', async () => {
    const sent = fakeFetch({ body: created });
    const { entries, value } = context();
    await trigger.onEnable(value);

    const { number, secret } = entries.get(STORE_KEY) as { number: string; secret: string };
    expect(number).toBe('N1');
    expect(secret).toMatch(/^[0-9a-f]{64}$/);
    expect(sent[0].form).toEqual({
      name: ['Activepieces flow1'],
      protocol: ['WEBHOOK'],
      events: ['LICENSE_CREATED'],
      endpoint: [`https://ap.example/api/v1/webhooks/flow1?secret=${secret}`],
      payload: ['{$}'],
    });
  });

  it('replaces a stale registration', async () => {
    const sent = fakeFetch({ status: 204 }, { body: created });
    await trigger.onEnable(context({ number: 'OLD', secret: 's' }).value);
    expect(sent.map((r) => `${r.method} ${r.path}`)).toEqual([
      'DELETE notification/OLD',
      'POST notification',
    ]);
  });

  it('says what the trigger needs when registering fails', async () => {
    fakeFetch({ status: 403, body: error('Forbidden') });
    await expect(trigger.onEnable(context().value)).rejects.toThrow('Admin role');
  });

  it('deletes it on disable, also when it is gone already', async () => {
    fakeFetch({ status: 400, body: error('Notification not found') });
    const { entries, value } = context({ number: 'N1', secret: 's' });
    await trigger.onDisable(value);
    expect(entries.size).toBe(0);
  });

  it.each([
    [401, 'Bad credentials'],
    [400, 'Something else'],
  ])('keeps it when deleting fails with HTTP %i, so that it can be tried again', async (status, message) => {
    fakeFetch({ status, body: error(message) });
    const { entries, value } = context({ number: 'N1', secret: 's' });
    await expect(trigger.onDisable(value)).rejects.toThrow(message);
    expect(entries.size).toBe(1);
  });
});

describe('testing a flow that is published', () => {
  const live = { number: 'LIVE', secret: 'l' };
  const test = { number: 'TEST', secret: 't' };

  it('registers the test beside the live notification and leaves that alone', async () => {
    const sent = fakeFetch({ body: created });
    const { entries, value } = context(live, TEST_URL);
    await trigger.onEnable(value);

    expect(sent.map((r) => `${r.method} ${r.path}`)).toEqual(['POST notification']);
    expect(sent[0].form?.['name']).toEqual(['Activepieces flow1 (test)']);
    expect(sent[0].form?.['endpoint']?.[0]).toMatch(/^https:\/\/ap\.example\/api\/v1\/webhooks\/flow1\/test\?secret=/);
    expect(entries.get(STORE_KEY)).toEqual(live);
    expect(entries.get(TEST_STORE_KEY)).toMatchObject({ number: 'N1' });
  });

  it('replaces only an earlier test registration', async () => {
    const sent = fakeFetch({ status: 204 }, { body: created });
    const { entries, value } = context(live, TEST_URL, test);
    await trigger.onEnable(value);

    expect(sent.map((r) => `${r.method} ${r.path}`)).toEqual([
      'DELETE notification/TEST',
      'POST notification',
    ]);
    expect(entries.get(STORE_KEY)).toEqual(live);
  });

  it('ends the test without removing the live notification', async () => {
    const sent = fakeFetch({ status: 204 });
    const { entries, value } = context(live, TEST_URL, test);
    await trigger.onDisable(value);

    expect(sent.map((r) => `${r.method} ${r.path}`)).toEqual(['DELETE notification/TEST']);
    expect(entries.get(STORE_KEY)).toEqual(live);
    expect(entries.has(TEST_STORE_KEY)).toBe(false);
  });

  it('disables the live flow without removing a running test', async () => {
    const sent = fakeFetch({ status: 204 });
    const { entries, value } = context(live, LIVE_URL, test);
    await trigger.onDisable(value);

    expect(sent.map((r) => `${r.method} ${r.path}`)).toEqual(['DELETE notification/LIVE']);
    expect(entries.has(STORE_KEY)).toBe(false);
    expect(entries.get(TEST_STORE_KEY)).toEqual(test);
  });

  it('accepts the secret of either registration, and no other', async () => {
    const body = { entities: { Event: [{ name: 'LICENSE_CREATED' }] } };
    const run = async (secret: string) => {
      const { value } = context(live, LIVE_URL, test);
      return trigger.run({
        ...(value as object),
        payload: { body, headers: {}, queryParams: { secret } },
      } as never);
    };
    expect(await run('l')).toHaveLength(1);
    expect(await run('t')).toHaveLength(1);
    expect(await run('x')).toEqual([]);
  });
});

describe('delivery', () => {
  const delivery = (secret: string | undefined, body: unknown) => ({
    body,
    headers: {},
    queryParams: { ...(secret ? { secret } : {}), extra: '1' },
  });
  const standard = { entities: { Event: [{ name: 'LICENSE_CREATED' }] } };

  it('runs the flow for a chosen event, without the secret in the output', () => {
    const [output] = readDelivery(delivery('s', standard), 's', ['LICENSE_CREATED']);
    expect(output).toMatchObject({ event: 'LICENSE_CREATED', body: standard, query: { extra: '1' } });
    expect(JSON.stringify(output)).not.toContain('"secret"');
  });

  it.each([undefined, '', 'x', 'S'])('ignores the secret %j', (secret) => {
    expect(readDelivery(delivery(secret, standard), 's', [])).toEqual([]);
  });

  it('ignores everything when no secret is stored', () => {
    expect(readDelivery(delivery('', standard), '', [])).toEqual([]);
  });

  it('ignores an event that was not chosen', () => {
    expect(readDelivery(delivery('s', standard), 's', ['LICENSEE_CREATED'])).toEqual([]);
  });
});

describe('dropdown', () => {
  const send = () => createSend({ apiKey: 'k' });
  const page = (number: string, name: string, pages: number) => ({
    body: items([item('Licensee', { number, name })], pages),
  });

  it('searches all pages by label', async () => {
    fakeFetch(page('A', 'Alice', 2), page('B', 'Bob', 2));
    expect(await loadOptions(send(), 'licensee', 'list', 'bob')).toEqual({
      options: [{ label: 'Bob (B)', value: 'B' }],
      more: false,
    });
  });

  it('stops browsing after ten pages and says so', async () => {
    const sent = fakeFetch(page('A', 'Alice', 50));
    expect((await loadOptions(send(), 'licensee', 'list')).more).toBe(true);
    expect(sent).toHaveLength(10);
  });
});
