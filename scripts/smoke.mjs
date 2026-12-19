// End-to-end check of the installed piece in a running Activepieces, against a
// stand-in for the NetLicensing API. No NetLicensing account is used.
// Run after "npm run local:up" and "npm run local:install".
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { AP_URL, signIn } from './api.mjs';

const { name: pieceName, version: pieceVersion } = JSON.parse(readFileSync('package.json', 'utf8'));
const API_KEY = 'smoke-key';

// --- Mock NetLicensing ------------------------------------------------------

const requests = [];
const item = (type, properties) => ({
  type,
  property: Object.entries(properties).map(([name, value]) => ({ name, value })),
});
const REPLIES = {
  'GET product': [item('Product', { number: 'P1', name: 'Smoke Product', active: 'true' })],
  'POST product/P1': [item('Product', { number: 'P1', name: 'Renamed', active: 'true' })],
  'POST licensee/C1/validate': [
    item('ProductModuleValidation', { productModuleNumber: 'M1', valid: 'true' }),
  ],
  'POST notification': [item('Notification', { number: 'N1' })],
};

const mock = createServer((req, res) => {
  let data = '';
  req.on('data', (chunk) => (data += chunk));
  req.on('end', () => {
    const path = new URL(req.url, 'http://mock').pathname.replace('/core/v2/rest/', '');
    const route = `${req.method} ${path}`;
    requests.push({ route, form: Object.fromEntries(new URLSearchParams(data)) });
    const expected = `Basic ${Buffer.from(`apiKey:${API_KEY}`).toString('base64')}`;
    if (req.headers.authorization !== expected) return res.writeHead(401).end();
    if (req.method === 'DELETE') return res.writeHead(204).end();
    res.writeHead(REPLIES[route] ? 200 : 400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ items: { item: REPLIES[route] ?? [], totalpages: '1' } }));
  });
});
// Docker Desktop reaches the host's loopback; on Linux set MOCK_BIND=0.0.0.0.
await new Promise((resolve) => mock.listen(0, process.env.MOCK_BIND ?? '127.0.0.1', resolve));
const baseUrl = `http://${process.env.MOCK_HOST ?? 'host.docker.internal'}:${mock.address().port}/core/v2/rest`;

// --- Activepieces -----------------------------------------------------------

const { api, projectId } = await signIn();
const step = (message) => console.log(`ok  ${message}`);
const requested = (route) => requests.filter((r) => r.route === route);

async function until(what, check, seconds = 90) {
  for (let i = 0; i < seconds; i++) {
    const found = await check();
    if (found) return found;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error(`Timed out waiting for ${what}`);
}

const piece = await api('GET', `pieces/${encodeURIComponent(pieceName)}`);
assert.equal(Object.keys(piece.actions).length, 62);
assert.equal(Object.keys(piece.triggers).length, 1);
step('piece is listed with 62 actions and 1 trigger');

const connection = (apiKey) =>
  api('POST', 'app-connections', {
    json: {
      type: 'CUSTOM_AUTH',
      externalId: 'netlicensing-smoke',
      displayName: 'NetLicensing smoke test',
      pieceName,
      pieceVersion,
      projectId,
      value: { type: 'CUSTOM_AUTH', props: { apiKey, baseUrl, allowHttp: true } },
    },
  });
await assert.rejects(connection('wrong-key'), /HTTP 4/);
const { id: connectionId } = await connection(API_KEY);
step('connection check rejects a wrong key and accepts the right one');

const auth = "{{connections['netlicensing-smoke']}}";
const flow = await api('POST', 'flows', { json: { displayName: 'NetLicensing smoke', projectId } });
const operation = (type, request) => api('POST', `flows/${flow.id}`, { json: { type, request } });

const options = await api('POST', 'pieces/options', {
  json: {
    projectId,
    pieceName,
    pieceVersion,
    actionOrTriggerName: 'update_product',
    propertyName: 'targetNumber',
    flowId: flow.id,
    flowVersionId: flow.version.id,
    input: { auth },
  },
});
assert.deepEqual(options.options.options, [{ label: 'Smoke Product (P1)', value: 'P1' }]);
step('dropdown lists the products');

await operation('UPDATE_TRIGGER', {
  name: 'trigger',
  type: 'PIECE_TRIGGER',
  valid: true,
  displayName: 'New Event',
  settings: {
    pieceName,
    pieceVersion,
    triggerName: 'netlicensing_event',
    input: { auth, events: ['LICENSE_CREATED'] },
    propertySettings: {},
  },
});

/** The input the flow editor saves: every property, untouched ones empty. */
function formInput(actionName, values) {
  const empty = {
    CHECKBOX: false,
    ARRAY: [],
    OBJECT: {},
    MULTI_SELECT_DROPDOWN: [],
    STATIC_MULTI_SELECT_DROPDOWN: [],
    SHORT_TEXT: '',
    LONG_TEXT: '',
    NUMBER: '',
  };
  const defaults = Object.entries(piece.actions[actionName].props)
    .filter(([key]) => key !== 'auth')
    .map(([key, prop]) => [key, prop.defaultValue ?? empty[prop.type]]);
  return { auth, ...Object.fromEntries(defaults), ...values };
}

let parentStep = 'trigger';
for (const [name, actionName, values] of [
  ['step_1', 'update_product', { targetNumber: 'P1', name: 'Renamed' }],
  ['step_2', 'validate_licensee', { targetNumber: 'C1' }],
  ['step_3', 'list_products', {}],
]) {
  await operation('ADD_ACTION', {
    parentStep,
    action: {
      name,
      type: 'PIECE',
      valid: true,
      displayName: actionName,
      settings: {
        pieceName,
        pieceVersion,
        actionName,
        input: formInput(actionName, values),
        propertySettings: {},
        errorHandlingOptions: {},
      },
    },
  });
  parentStep = name;
}

await operation('LOCK_AND_PUBLISH', { status: 'ENABLED' });
const created = await until('the webhook registration', () => requested('POST notification')[0]);
assert.equal(created.form.events, 'LICENSE_CREATED');
const endpoint = new URL(created.form.endpoint);
assert.match(endpoint.searchParams.get('secret'), /^[0-9a-f]{64}$/);
await until('the flow to be enabled', async () => {
  const current = await api('GET', `flows/${flow.id}`);
  return current.status === 'ENABLED' && current.operationStatus === 'NONE';
});
step('enabling the flow registers a webhook with a secret');

const runs = async () => (await api('GET', `flow-runs?projectId=${projectId}&flowId=${flow.id}`)).data;
const deliver = (secret) => {
  const url = new URL(`${endpoint.pathname}${endpoint.search}`, AP_URL);
  url.searchParams.set('secret', secret);
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ entities: { Event: [{ name: 'LICENSE_CREATED' }] } }),
  });
};

await deliver('wrong');
await new Promise((resolve) => setTimeout(resolve, 8000));
assert.equal((await runs()).length, 0);
step('a delivery with a wrong secret starts no run');

await deliver(endpoint.searchParams.get('secret'));
const run = await until('the flow run', async () => {
  const [first] = await runs();
  return first && !['QUEUED', 'RUNNING'].includes(first.status) && first;
});
const { steps } = await api('GET', `flow-runs/${run.id}`);
assert.equal(run.status, 'SUCCEEDED', JSON.stringify(steps));
assert.equal(steps.trigger.output.event, 'LICENSE_CREATED');
step('a delivery with the secret runs the flow');

assert.deepEqual(requested('POST product/P1')[0].form, { name: 'Renamed' });
step('update sends only the entered field, not the empty form values');
assert.deepEqual(requested('POST licensee/C1/validate')[0].form, {});
assert.equal(steps.step_2.output.validations.M1.valid, true);
assert.equal(steps.step_3.output[0].number, 'P1');
step('validate and list return converted results');

await operation('CHANGE_STATUS', { status: 'DISABLED' });
await until('the webhook removal', () => requested('DELETE notification/N1')[0]);
step('disabling the flow removes the webhook');

await api('DELETE', `flows/${flow.id}`);
await api('DELETE', `app-connections/${connectionId}`);
mock.close();
console.log('Smoke test passed');
