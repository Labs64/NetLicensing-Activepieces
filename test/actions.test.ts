import { afterEach, describe, expect, it, vi } from 'vitest';
import { netlicensing } from '../src';
import { AUTH, fakeFetch, item, items, untouched } from './helpers';

afterEach(() => vi.unstubAllGlobals());

const actions = netlicensing.actions();

async function run(name: string, propsValue: Record<string, unknown> = {}) {
  const action = actions[name];
  return action.run({
    auth: AUTH,
    propsValue: { ...untouched(action.props as never), ...propsValue },
  } as never);
}

const target = { targetNumber: 'X 1' };

/** Every operation: action name, the values it needs, and the request it sends. */
const REQUESTS: Array<[string, Record<string, unknown>, string]> = [
  ['create_product', { name: 'n', version: '1' }, 'POST product'],
  ['delete_product', target, 'DELETE product/X%201'],
  ['get_product', target, 'GET product/X%201'],
  ['list_products', {}, 'GET product'],
  ['resolve_promo_code', { ...target, promoCode: 'A/B' }, 'POST product/X%201/discount/A%2FB/resolve'],
  ['update_product', target, 'POST product/X%201'],
  ['create_product_module', { parentNumber: 'P', name: 'n', licensingModel: 'Floating' }, 'POST productmodule'],
  ['delete_product_module', target, 'DELETE productmodule/X%201'],
  ['get_product_module', target, 'GET productmodule/X%201'],
  ['list_product_modules', {}, 'GET productmodule'],
  ['render_pricing_table', target, 'GET licensingmodel/PricingTable/render'],
  ['update_product_module', target, 'POST productmodule/X%201'],
  ['create_license_template', { parentNumber: 'M', name: 'n', licenseType: 'FEATURE' }, 'POST licensetemplate'],
  ['delete_license_template', target, 'DELETE licensetemplate/X%201'],
  ['get_license_template', target, 'GET licensetemplate/X%201'],
  ['list_license_templates', {}, 'GET licensetemplate'],
  ['update_license_template', target, 'POST licensetemplate/X%201'],
  ['activate_licensee', target, 'POST licensee/X%201'],
  ['create_licensee', { parentNumber: 'P' }, 'POST licensee'],
  ['deactivate_licensee', target, 'POST licensee/X%201'],
  ['delete_licensee', target, 'DELETE licensee/X%201'],
  ['get_licensee', target, 'GET licensee/X%201'],
  ['list_licensees', {}, 'GET licensee'],
  ['transfer_licenses', { ...target, sourceLicenseeNumber: 'S' }, 'POST licensee/X%201/transfer'],
  ['update_licensee', target, 'POST licensee/X%201'],
  ['validate_licensee', target, 'POST licensee/X%201/validate'],
  ['activate_license', target, 'POST license/X%201'],
  ['create_license', { parentNumber: 'C', licenseTemplateNumber: 'T' }, 'POST license'],
  ['deactivate_license', target, 'POST license/X%201'],
  ['delete_license', target, 'DELETE license/X%201'],
  ['get_license', target, 'GET license/X%201'],
  ['list_licenses', {}, 'GET license'],
  ['update_license', target, 'POST license/X%201'],
  ['create_bundle', { name: 'n', licenseTemplateNumbers: ['T1', 'T2'] }, 'POST bundle'],
  ['delete_bundle', target, 'DELETE bundle/X%201'],
  ['get_bundle', target, 'GET bundle/X%201'],
  ['list_bundles', {}, 'GET bundle'],
  ['obtain_bundle', { ...target, licenseeNumber: 'C' }, 'POST bundle/X%201/obtain'],
  ['update_bundle', target, 'POST bundle/X%201'],
  ['create_token', {}, 'POST token'],
  ['delete_token', target, 'DELETE token/X%201'],
  ['get_token', target, 'GET token/X%201'],
  ['list_tokens', {}, 'GET token'],
  ['create_transaction', {}, 'POST transaction'],
  ['get_transaction', target, 'GET transaction/X%201'],
  ['list_transactions', {}, 'GET transaction'],
  ['send_order_confirmation', target, 'GET transaction/X%201/sendorderconfirmation'],
  ['update_transaction', target, 'POST transaction/X%201'],
  ['create_notification', { name: 'n', events: ['LICENSE_CREATED'], endpoint: 'https://e.example' }, 'POST notification'],
  ['delete_notification', target, 'DELETE notification/X%201'],
  ['get_notification', target, 'GET notification/X%201'],
  ['list_notifications', {}, 'GET notification'],
  ['update_notification', target, 'POST notification/X%201'],
  ['get_payment_method', target, 'GET paymentmethod/X%201'],
  ['list_payment_methods', {}, 'GET paymentmethod'],
  ['update_payment_method', target, 'POST paymentmethod/X%201'],
  ['get_report', {}, 'GET reporting/requests-day'],
  ['list_countries', {}, 'GET utility/countries'],
  ['list_currencies', {}, 'GET utility/currencies'],
  ['list_license_types', {}, 'GET utility/licenseTypes'],
  ['list_licensing_models', {}, 'GET utility/licensingModels'],
];

const TABLE = '<div class="nlic-pricing-table"></div>';

describe('actions', () => {
  it('has one action per operation, and the custom call', () => {
    expect(Object.keys(actions).sort()).toEqual(
      [...REQUESTS.map(([name]) => name), 'custom_api_call'].sort(),
    );
  });

  it.each(REQUESTS)('%s', async (name, values, expected) => {
    const sent = fakeFetch(name === 'render_pricing_table' ? { body: TABLE } : {});
    await run(name, values);
    expect(sent.map((r) => `${r.method} ${r.path}`)).toEqual([expected]);
  });

  it('gives every action a description', () => {
    for (const action of Object.values(actions)) {
      expect(action.description, action.name).toBeTruthy();
      expect(action.displayName, action.name).toBeTruthy();
    }
  });
});

describe('pricing table', () => {
  it('returns the table, and refuses another page such as a sign-in page of a proxy', async () => {
    fakeFetch({ body: TABLE }, { body: '<html>Sign in</html>' });
    expect(await run('render_pricing_table', target)).toEqual({ html: TABLE });
    await expect(run('render_pricing_table', target)).rejects.toThrow('is not a pricing table');
  });
});

describe('fields every entity has', () => {
  it('sends the number and state of a new token, and renames a notification', async () => {
    const sent = fakeFetch({});
    await run('create_token', { number: 'T1', active: 'false' });
    await run('update_notification', { ...target, number: 'N2' });
    expect(sent[0].form).toMatchObject({ number: ['T1'], active: ['false'] });
    expect(sent[1].form).toEqual({ number: ['N2'] });
  });
});

describe('update', () => {
  it.each(REQUESTS.filter(([name]) => name.startsWith('update_')))(
    '%s sends nothing for untouched fields',
    async (name) => {
      const sent = fakeFetch({});
      await run(name, target);
      expect(sent[0].form).toEqual({});
    },
  );

  it('sends only what was entered, including a No', async () => {
    const sent = fakeFetch({});
    await run('update_product', { ...target, active: 'false', number: 'NEW' });
    expect(sent[0].form).toEqual({ active: ['false'], number: ['NEW'] });
  });

  it('repeats discounts, and clears them only when asked', async () => {
    const sent = fakeFetch({});
    await run('update_product', { ...target, discount: ['1;EUR;1%', '2;EUR;2%'] });
    await run('update_product', { ...target, clearDiscounts: true });
    expect(sent[0].form['discount']).toEqual(['1;EUR;1%', '2;EUR;2%']);
    expect(sent[1].form).toEqual({ discount: [''] });
  });

  it('clears a field with an empty custom property', async () => {
    const sent = fakeFetch({});
    await run('update_product', { ...target, customProperties: { description: '' } });
    expect(sent[0].form).toEqual({ description: [''] });
  });

  it('maps the PayPal subject to its API name', async () => {
    const sent = fakeFetch({});
    await run('update_payment_method', { ...target, paypalSubject: 'a@b.example' });
    expect(sent[0].form).toEqual({ 'paypal.subject': ['a@b.example'] });
  });
});

describe('create', () => {
  it('activates a new entity and names the parent', async () => {
    const sent = fakeFetch({ body: items([item('License', { number: 'L', active: 'true' })]) });
    const result = await run('create_license', { parentNumber: 'C', licenseTemplateNumber: 'T' });
    expect(sent[0].form).toEqual({
      active: ['true'],
      licenseeNumber: ['C'],
      licenseTemplateNumber: ['T'],
    });
    expect(result).toEqual({ number: 'L', active: true });
  });

  it('lets the user create an inactive entity', async () => {
    const sent = fakeFetch({});
    await run('create_licensee', { parentNumber: 'P', active: 'false' });
    expect(sent[0].form['active']).toEqual(['false']);
  });
});

describe('list', () => {
  it('pages, filters and limits', async () => {
    const page = (n: string) => ({ body: items([item('Licensee', { number: n })], 3) });
    const sent = fakeFetch(page('A'), page('B'), page('C'));
    const result = await run('list_licensees', {
      limit: 2,
      productNumber: 'P',
      customFilters: { active: 'true' },
    });
    expect(result).toEqual([{ number: 'A' }, { number: 'B' }]);
    expect(sent.map((r) => r.query['filter'])).toEqual([
      'active=true;productNumber=P;page=0;items=100',
      'active=true;productNumber=P;page=1;items=100',
    ]);
  });

  it('uses the default limit when the field was cleared', async () => {
    fakeFetch({ body: items([item('Licensee', { number: 'A' })]) });
    expect(await run('list_licensees', { limit: '' })).toEqual([{ number: 'A' }]);
  });

  it('refuses a limit below 1', async () => {
    fakeFetch({});
    await expect(run('list_licensees', { limit: 0 })).rejects.toThrow('Limit must be 1 or more');
  });

  it('refuses a filter value that would add another filter', async () => {
    fakeFetch({});
    await expect(run('list_licensees', { productNumber: 'P;x=1' })).rejects.toThrow('must not contain');
  });

  it('stops Return All above 10,000 results', async () => {
    fakeFetch({ body: items([item('Product', { number: 'P' })], 101) });
    await expect(run('list_products', { returnAll: true })).rejects.toThrow('10,000');
  });
});

describe('validate', () => {
  it('numbers the module parameters and keys the result by module', async () => {
    const sent = fakeFetch({
      body: {
        ttl: '2030-01-01T00:00:00Z',
        ...items([item('ProductModuleValidation', { productModuleNumber: 'M1', valid: 'true' })]),
      },
    });
    const result = await run('validate_licensee', {
      ...target,
      dryRun: true,
      moduleParameters: [
        { moduleNumber: 'M1', name: 'sessionId', value: 's' },
        { moduleNumber: 'M2', name: 'nodeSecret', value: 'n' },
      ],
    });
    expect(sent[0].form).toEqual({
      dryRun: ['true'],
      productModuleNumber0: ['M1'],
      sessionId0: ['s'],
      productModuleNumber1: ['M2'],
      nodeSecret1: ['n'],
    });
    expect(result).toEqual({
      validations: { M1: { productModuleNumber: 'M1', valid: true } },
      ttl: '2030-01-01T00:00:00Z',
    });
  });
});

describe('notification', () => {
  it('masks the secret of a trigger webhook', async () => {
    fakeFetch({
      body: items([
        item('Notification', { name: 'Activepieces f1', endpoint: 'https://a.example/w?secret=abc' }),
      ]),
    });
    expect(await run('get_notification', target)).toMatchObject({
      endpoint: 'https://a.example/w?secret=***',
    });
  });

  it('refuses to write the mask back', async () => {
    const sent = fakeFetch({});
    await expect(
      run('update_notification', { ...target, endpoint: 'https://a.example/w?secret=***' }),
    ).rejects.toThrow('masked');
    expect(sent).toHaveLength(0);
  });
});

describe('custom API call', () => {
  const call = (values: Record<string, unknown>) => run('custom_api_call', values);

  it('sends form fields with the API key', async () => {
    const sent = fakeFetch({ body: { ok: 1 } });
    expect(await call({ method: 'POST', path: '/product', params: { name: 'n' } })).toEqual({
      status: 200,
      body: { ok: 1 },
    });
    expect(sent[0].form).toEqual({ name: ['n'] });
    expect(sent[0].headers['Authorization']).toBe(
      `Basic ${Buffer.from('apiKey:test-key').toString('base64')}`,
    );
  });

  it.each(['https://evil.example/x', 'HTTP://evil.example', 'product?a=1', ''])(
    'never sends the API key for %j',
    async (path) => {
      const sent = fakeFetch({});
      await expect(call({ path })).rejects.toThrow('path below the Base URL');
      expect(sent).toHaveLength(0);
    },
  );

  it('throws on failure unless told otherwise', async () => {
    fakeFetch({ status: 400, body: { a: 1 } });
    await expect(call({ path: 'product/x' })).rejects.toThrow('HTTP 400');
    expect(await call({ path: 'product/x', failsafe: true })).toMatchObject({ status: 400 });
  });
});

describe('a payment method', () => {
  const sent = items([
    item('PaymentMethod', {
      number: 'STRIPE',
      active: 'true',
      'stripe.accessToken': 'sk_secret',
      'stripe.refreshToken': 'rt_secret',
      'stripe.publishableKey': 'pk_public',
      'stripe.userId': 'acct_1',
      'paypal.subject': 'shop@example.com',
    }),
  ]);
  const expected = {
    number: 'STRIPE',
    active: true,
    'stripe.publishableKey': 'pk_public',
    'stripe.userId': 'acct_1',
    'paypal.subject': 'shop@example.com',
  };

  it.each(['get_payment_method', 'update_payment_method'])('gives no provider secrets to %s', async (name) => {
    fakeFetch({ body: sent });
    expect(await run(name, target)).toEqual(expected);
  });

  it('gives no provider secrets to the list', async () => {
    fakeFetch({ body: sent });
    expect(await run('list_payment_methods')).toEqual([expected]);
  });
});

describe('a list scoped by a value that turns out empty', () => {
  it.each<[string, Record<string, unknown>, string]>([
    ['list_licenses', { licenseeNumber: '' }, 'Licensee'],
    ['list_licenses', { licenseeNumber: null }, 'Licensee'],
    ['list_licensees', { productNumber: '' }, 'Product'],
    ['list_license_templates', { productModuleNumber: '' }, 'Product Module'],
    ['list_tokens', { tokenType: '' }, 'Token Type'],
    ['list_transactions', { shopOnly: '' }, 'Shop Only'],
    ['list_licensees', { customFilters: { name: '' } }, 'name'],
    ['list_licensees', { customFilters: { '': 'Ann' } }, 'Custom Filters'],
  ])('stops %s with %j', async (name, values, label) => {
    const sent = fakeFetch({});
    await expect(run(name, values)).rejects.toThrow(`${label} is empty`);
    expect(sent).toHaveLength(0);
  });

  it('ignores a row of Custom Filters with nothing in it', async () => {
    const sent = fakeFetch({});
    await run('list_licensees', { customFilters: { '': '' } });
    expect(sent[0].query['filter']).toBe('page=0;items=100');
  });
});

describe('a blank row of Volume Discounts', () => {
  it.each([[['']], [[null]], [[undefined]]])('%j leaves the discounts alone', async (discount) => {
    const sent = fakeFetch({});
    await run('update_product', { ...target, discount });
    expect(sent[0].form).toEqual({});
  });

  it('is skipped next to a filled one', async () => {
    const sent = fakeFetch({});
    await run('update_product', { ...target, discount: ['', '1;EUR;1%'] });
    expect(sent[0].form).toEqual({ discount: ['1;EUR;1%'] });
  });
});

describe('a feature numbered "valid"', () => {
  it('keeps the module result, and the feature in validList', async () => {
    fakeFetch({
      body: items([
        {
          ...item('ProductModuleValidation', { productModuleNumber: 'M1', valid: 'true' }),
          list: [{ name: 'valid', property: [{ name: 'valid', value: 'false' }] }],
        },
      ]),
    });
    expect(await run('validate_licensee', target)).toMatchObject({
      validations: { M1: { valid: true, validList: [{ valid: false }] } },
    });
  });
});

describe('transfer', () => {
  it('says that the source licensee is deleted', () => {
    expect(actions['transfer_licenses'].description).toContain('NetLicensing then deletes that');
  });
});

describe('the License Templates of a bundle', () => {
  it('can be searched', () => {
    expect(actions['create_bundle'].props).toMatchObject({
      licenseTemplateNumbers: { refreshOnSearch: true },
    });
  });
});

describe('custom API call with a webhook secret', () => {
  const secret = 'ab'.repeat(32);
  const endpoint = `https://ap.example/api/v1/webhooks/f1?secret=${secret}`;
  const call = (values: Record<string, unknown>) => run('custom_api_call', values);

  it.each([200, 400])('masks it in an answer with status %i', async (status) => {
    fakeFetch({ status, body: items([item('Notification', { name: 'renamed', endpoint })]) });
    const result = JSON.stringify(await call({ path: 'notification', failsafe: true }));
    expect(result).toContain('?secret=***');
    expect(result).not.toContain(secret);
  });

  it('masks it in the error message', async () => {
    fakeFetch({ status: 400, body: { endpoint } });
    await expect(call({ path: 'notification' })).rejects.not.toThrow(secret);
  });

  it('refuses to write the mask back', async () => {
    const sent = fakeFetch({});
    await expect(
      call({ method: 'POST', path: 'notification/N', params: { endpoint: 'https://a.example/w?secret=***' } }),
    ).rejects.toThrow('masked');
    expect(sent).toHaveLength(0);
  });
});

describe('custom API call with an empty value', () => {
  it('sends it, which clears the field', async () => {
    const sent = fakeFetch({});
    await run('custom_api_call', { method: 'POST', path: 'licensee/C', params: { email: '', '': '' } });
    expect(sent[0].form).toEqual({ email: [''] });
  });
});
