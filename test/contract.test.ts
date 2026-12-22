/**
 * Behaviour that follows from the OpenAPI description, the wiki, or what the
 * service was seen to do on the demo account (list filters, December 2026).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { netlicensing } from '../src';
import { customRequest } from '../src/lib/actions/custom-api-call';
import { baseUrlOf } from '../src/lib/api/transport';
import { registerNotification, readDelivery } from '../src/lib/triggers/event';
import { AUTH, fakeFetch, item, items, untouched } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const actions = netlicensing.actions();

type Prop = { required?: boolean; defaultValue?: unknown; options?: { options: Array<{ value: string }> } };
const propsOf = (name: string) => actions[name].props as unknown as Record<string, Prop>;
const values = (prop: Prop) => prop.options?.options.map((o) => o.value);

async function run(name: string, propsValue: Record<string, unknown> = {}) {
  const action = actions[name];
  return action.run({
    auth: AUTH,
    propsValue: { ...untouched(action.props as never), ...propsValue },
  } as never);
}

describe('transaction fields', () => {
  it.each(['create_transaction', 'update_transaction'])('%s offers what the API description and the wiki name', (name) => {
    const props = propsOf(name);
    expect(values(props['status'])).toEqual(['CANCELLED', 'CLOSED', 'PENDING']);
    expect(values(props['source'])).toEqual(['SHOP']);
    for (const field of ['dateCreated', 'dateClosed', 'paymentMethod']) {
      expect(props).not.toHaveProperty(field);
    }
  });
});

describe('required fields', () => {
  it.each([
    ['create_product', 'version'],
    ['create_bundle', 'licenseTemplateNumbers'],
    ['create_token', 'tokenType'],
    ['create_transaction', 'status'],
    ['create_transaction', 'source'],
  ])('%s does not require %s', (name, field) => {
    expect(propsOf(name)[field].required).toBeFalsy();
  });

  it('leaves the token type to NetLicensing', async () => {
    const sent = fakeFetch({});
    await run('create_token');
    expect(sent[0].form).toEqual({});
  });
});

describe('custom filters', () => {
  const licensees = items([
    item('Licensee', { number: 'A', name: 'Ann', credit: '49.90' }),
    item('Licensee', { number: 'B', name: 'Bob' }),
  ]);

  it('matches in the step what NetLicensing would ignore', async () => {
    const sent = fakeFetch({ body: licensees });
    const result = await run('list_licensees', { customFilters: { active: 'true', name: 'Ann' } });
    expect(sent[0].query['filter']).toBe('active=true;page=0;items=100');
    expect(result).toEqual([{ number: 'A', name: 'Ann', credit: '49.90' }]);
  });

  it('compares the text as NetLicensing sends it', async () => {
    fakeFetch({ body: items([item('License', { number: 'L', price: '49.90' })]) });
    expect(await run('list_licenses', { customFilters: { price: '49.90' } })).toEqual([
      { number: 'L', price: 49.9 },
    ]);
  });

  it('knows that license templates ignore the active state', async () => {
    const sent = fakeFetch({
      body: items([
        item('LicenseTemplate', { number: 'ON', active: 'true' }),
        item('LicenseTemplate', { number: 'OFF', active: 'false' }),
      ]),
    });
    expect(await run('list_license_templates', { customFilters: { active: 'false' } })).toEqual([
      { number: 'OFF', active: false },
    ]);
    expect(sent[0].query['filter']).toBe('page=0;items=100');
  });

  it('reads further pages until the limit is filled', async () => {
    const page = (name: string) => ({ body: items([item('Licensee', { number: name, name })], 3) });
    const sent = fakeFetch(page('x'), page('Ann'), page('y'));
    expect(await run('list_licensees', { limit: 1, customFilters: { name: 'Ann' } })).toHaveLength(1);
    expect(sent).toHaveLength(2);
  });

  it('gives up after 10,000 entries rather than answering with part of them', async () => {
    fakeFetch({ body: items([item('Licensee', { number: 'x' })], 101) });
    await expect(run('list_licensees', { customFilters: { name: 'Ann' } })).rejects.toThrow('10,000');
  });
});

describe('limit', () => {
  it('cannot be above what Return All reads', async () => {
    const sent = fakeFetch({});
    await expect(run('list_products', { limit: 10_001 })).rejects.toThrow('10,000');
    expect(sent).toHaveLength(0);
  });
});

describe('countries', () => {
  it('asks the list without paging, which it does not have', async () => {
    const sent = fakeFetch({});
    await run('list_countries');
    expect(sent[0].query).toEqual({});
  });
});

describe('validation', () => {
  const answer = {
    ttl: '2030-01-01T00:00:00Z',
    infos: { info: [{ type: 'WARNING', id: 'w', value: 'Careful' }] },
    ...items([
      item('Licensee', { number: 'I1', active: 'true' }),
      item('ProductModuleValidation', { productModuleNumber: 'M1', valid: 'true' }),
    ]),
  };

  it('returns the licensee and what NetLicensing has to say', async () => {
    fakeFetch({ body: answer });
    expect(await run('validate_licensee', { targetNumber: 'I1' })).toMatchObject({
      licensee: { number: 'I1', active: true },
      infos: [{ type: 'WARNING', id: 'w', value: 'Careful' }],
    });
  });

  it('refuses a module parameter given twice', async () => {
    const sent = fakeFetch({});
    const row = { moduleNumber: 'M1', name: 'sessionId', value: 'a' };
    await expect(
      run('validate_licensee', { targetNumber: 'I1', moduleParameters: [row, { ...row, value: 'b' }] }),
    ).rejects.toThrow('sessionId');
    expect(sent).toHaveLength(0);
  });
});

describe('tokens', () => {
  it.each(['create_token', 'get_token', 'list_tokens'])('%s returns no private key', async (name) => {
    fakeFetch({ body: items([item('Token', { number: 'K', privateKey: 'secret-key' })]) });
    expect(JSON.stringify(await run(name, { targetNumber: 'K' }))).not.toContain('secret-key');
  });
});

describe('actions an agent may not pick', () => {
  it('keeps keys, webhooks, payment settings and deletion to people', () => {
    const humanOnly = Object.values(actions)
      .filter((action) => action.audience === 'human')
      .map((action) => action.name)
      .sort();
    expect(humanOnly).toEqual(
      [
        'create_notification',
        'create_token',
        'custom_api_call',
        'delete_bundle',
        'delete_license',
        'delete_license_template',
        'delete_licensee',
        'delete_notification',
        'delete_product',
        'delete_product_module',
        'delete_token',
        'get_token',
        'list_tokens',
        'transfer_licenses',
        'update_notification',
        'update_payment_method',
      ].sort(),
    );
  });
});

describe('supported releases', () => {
  // The piece sets `audience` and `aiMetadata` on its actions, which the framework of Activepieces
  // has from release 0.85.0 (0.82.0 to 0.84.0 do not), and uses `flows.current` and `webhookUrl`.
  it('start at the first release that has what the piece uses', () => {
    expect(netlicensing.minimumSupportedRelease).toBe('0.85.0');
  });
});

describe('Custom API Call', () => {
  it('says that secrets of tokens and payment methods come back as they are', () => {
    const { description } = actions['custom_api_call'] as { description: string };
    expect(description).toMatch(/private keys/);
    expect(description).toMatch(/payment provider/);
  });
});

describe('webhook events', () => {
  const deliver = (body: unknown) =>
    readDelivery({ body, headers: {}, queryParams: { secret: 's' } }, 's', ['LICENSE_CREATED']);

  // The wiki names the event in entities.Event[0].name, and nowhere else.
  it.each([
    ['another event', { entities: { Event: [{ name: 'SOMETHING_NEW' }] } }],
    ['no event', { entities: {} }],
    ['a name elsewhere', { event: 'LICENSE_CREATED' }],
  ])('starts nothing for %s', (_case, body) => {
    expect(deliver(body)).toEqual([]);
  });

  it('refuses to register without an event', async () => {
    const sent = fakeFetch({});
    await expect(registerNotification(vi.fn(), 'f', 'https://a.example/w', [])).rejects.toThrow('event');
    expect(sent).toHaveLength(0);
  });
});

describe('role named by an action', () => {
  // x-netlicensing-roles of the OpenAPI description.
  it.each([
    ['resolve_promo_code', 'API key role: Licensee or higher.'],
    ['render_pricing_table', 'API key role: Analytics or higher.'],
    ['send_order_confirmation', 'API key role: Analytics or higher.'],
    ['get_report', 'API key role: Analytics or higher.'],
    ['create_token', 'API key role: Licensee or higher for Shop and Action tokens, Admin for the others.'],
  ])('%s', (name, role) => {
    expect(actions[name].description).toContain(role);
  });
});

describe('addresses', () => {
  it.each(['../x', 'product/../../x', 'product/%2E%2e/x', './product'])(
    'never steps out of the Base URL with %j',
    async (path) => {
      const send = vi.fn();
      await expect(customRequest(send, 'GET', path, {}, false)).rejects.toThrow('path below the Base URL');
      expect(send).not.toHaveBeenCalled();
    },
  );

  it.each([
    'https://user:hunter2@agent.example/core/v2/rest',
    'https://agent.example/core/v2/rest?key=hunter2',
    'https://agent.example/core/v2/rest#hunter2',
    'hunter2 is not an address',
  ])('refuses the Base URL %j without repeating it', (baseUrl) => {
    expect(() => baseUrlOf({ baseUrl })).toThrow('Base URL');
    expect(() => baseUrlOf({ baseUrl })).not.toThrow('hunter2');
  });
});

describe('dry run', () => {
  // Seen on the demo account: an unknown licensee is created all the same.
  it('does not promise that nothing is saved', () => {
    const { description } = propsOf('validate_licensee')['dryRun'] as { description?: string };
    expect(description).toContain('unknown licensee is still created');
  });
});
