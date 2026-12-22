/**
 * The NetLicensing REST API, independent of Activepieces and of how requests are sent.
 * Reference: https://netlicensing.io/wiki/restful-api
 */

export interface ApiRequest {
  method: 'GET' | 'POST' | 'DELETE';
  /** Path below the base URL, without a leading slash. */
  path: string;
  /** Query string for GET and DELETE, form body for POST. Arrays repeat the parameter. */
  params: Record<string, string | string[]>;
  /** Response format; JSON unless the endpoint renders HTML. */
  accept?: 'text/html';
  /** A GET with a side effect, such as sending mail: never repeated after a failure. */
  once?: boolean;
}

export interface ApiResponse {
  status: number;
  body?: unknown;
  /** Seconds from the Retry-After header of a 429 response. */
  retryAfter?: string;
}

export type Send = (request: ApiRequest) => Promise<ApiResponse>;

interface Info {
  id?: string;
  type?: string;
  value?: string;
}

export class NetLicensingError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly infos: Info[] = [],
  ) {
    super(message);
    this.name = 'NetLicensingError';
  }
}

interface Item {
  type?: string;
  name?: string;
  property?: Array<{ name: string; value: string | null }>;
  list?: Item[];
}

interface Body {
  infos?: { info?: Info[] };
  items?: { item?: Item[]; totalpages?: string; totalitems?: string };
  ttl?: string;
}

interface ResourceInfo {
  path: string;
  /** Item type in responses. */
  type: string;
}

const RESOURCES: Record<string, ResourceInfo> = {
  product: { path: 'product', type: 'Product' },
  productModule: { path: 'productmodule', type: 'ProductModule' },
  licenseTemplate: { path: 'licensetemplate', type: 'LicenseTemplate' },
  licensee: { path: 'licensee', type: 'Licensee' },
  license: { path: 'license', type: 'License' },
  bundle: { path: 'bundle', type: 'Bundle' },
  token: { path: 'token', type: 'Token' },
  transaction: { path: 'transaction', type: 'Transaction' },
  notification: { path: 'notification', type: 'Notification' },
  paymentMethod: { path: 'paymentmethod', type: 'PaymentMethod' },
  report: { path: 'reporting', type: 'Chart' },
};

const UTILITY: Record<string, ResourceInfo> = {
  listCountries: { path: 'utility/countries', type: 'Country' },
  listCurrencies: { path: 'utility/currencies', type: 'Currency' },
  listLicenseTypes: { path: 'utility/licenseTypes', type: 'LicenseType' },
  listLicensingModels: { path: 'utility/licensingModels', type: 'LicensingModelProperties' },
};

export const OPERATIONS = {
  product: ['create', 'delete', 'get', 'list', 'resolveDiscount', 'update'],
  productModule: ['create', 'delete', 'get', 'list', 'renderPricingTable', 'update'],
  licenseTemplate: ['create', 'delete', 'get', 'list', 'update'],
  licensee: ['activate', 'create', 'deactivate', 'delete', 'get', 'list', 'transfer', 'update', 'validate'],
  license: ['activate', 'create', 'deactivate', 'delete', 'get', 'list', 'update'],
  bundle: ['create', 'delete', 'get', 'list', 'obtain', 'update'],
  token: ['create', 'delete', 'get', 'list'],
  transaction: ['create', 'get', 'list', 'sendOrderConfirmation', 'update'],
  notification: ['create', 'delete', 'get', 'list', 'update'],
  paymentMethod: ['get', 'list', 'update'],
  report: ['get'],
  utility: ['listCountries', 'listCurrencies', 'listLicenseTypes', 'listLicensingModels'],
} as const;

export type Resource = keyof typeof OPERATIONS;

/** Request parameter that carries the parent number on create. */
const PARENT_PARAM: Record<string, string> = {
  licensee: 'productNumber',
  productModule: 'productNumber',
  licenseTemplate: 'productModuleNumber',
  license: 'licenseeNumber',
};

/** Deleting these also takes a forceCascade flag; tokens, bundles and notifications do not. */
export const CASCADING: readonly string[] = [
  'product',
  'productModule',
  'licenseTemplate',
  'licensee',
  'license',
];

export interface OperationParams {
  number?: string;
  parentNumber?: string;
  licenseTemplateNumber?: string;
  sourceLicenseeNumber?: string;
  licenseeNumber?: string;
  forceCascade?: boolean;
  filter?: Record<string, string>;
  transactionNumber?: string;
  promoCode?: string;
  cartTotal?: string;
  reportName?: string;
  properties?: Record<string, unknown>;
  // validate
  productNumber?: string;
  licenseeName?: string;
  licenseeSecret?: string;
  dryRun?: boolean;
  forOfflineUse?: boolean;
  moduleParameters?: Record<string, Record<string, string>>;
}

export type Entity = Record<string, unknown>;

// The API sends every value as a string. These are converted; the rest stay as sent.
const NUMERIC = new Set([
  'discount',
  'grandTotal',
  'maxCheckoutValidity',
  'maxSessions',
  'price',
  'quantity',
  'quota',
  'redThreshold',
  'timeVolume',
  'usedQuantity',
  'vatPercent',
  'yellowThreshold',
]);
const RENAMED: Record<string, string> = { datecreated: 'dateCreated', dateclosed: 'dateClosed' };

// Identifiers and free text stay as sent, even when they read like a boolean.
const TEXT =
  /^(number|name|aliases|description|version|licensingInfo|promoCode|parentfeature|parentFeature)$|(Number|Name)$/;

// A payment method comes with the secrets of the payment provider, such as
// stripe.accessToken, so only these are returned.
const PUBLIC_PAYMENT = new Set([
  'active',
  'number',
  'paypal.subject',
  'stripe.publishableKey',
  'stripe.userId',
]);

function convert(name: string, value: string | null): unknown {
  if ((value === 'true' || value === 'false') && !TEXT.test(name)) return value === 'true';
  if (value && NUMERIC.has(name) && Number.isFinite(Number(value))) return Number(value);
  return value;
}

export function toEntity(item: Item): Entity {
  const out: Entity = {};
  for (const { name, value } of item.property ?? []) {
    if (item.type === 'PaymentMethod' && !PUBLIC_PAYMENT.has(name)) continue;
    // The signing key of an API key token stays out of the run history.
    if (item.type === 'Token' && name === 'privateKey') continue;
    out[RENAMED[name] ?? name] = convert(name, value);
  }
  for (const list of item.list ?? []) {
    const name = list.name ?? 'list';
    // A property of the same name, such as a feature numbered "valid", keeps it.
    const key = name in out && !Array.isArray(out[name]) ? `${name}List` : name;
    ((out[key] ??= []) as Entity[]).push(toEntity(list));
  }
  for (const key of ['events', 'licenseTemplateNumbers']) {
    if (typeof out[key] === 'string') out[key] = (out[key] as string).split(',');
  }
  return out;
}

export const NOTIFICATION_NAME_PREFIX = 'Activepieces ';

/** The shape of the secret the trigger generates: 32 random bytes in hex. */
const TRIGGER_SECRET = /[?&]secret=[0-9a-f]{64}(?![^&#])/;

/**
 * Hides the secret of webhooks that the trigger registered, also after they were
 * renamed. Other secrets belong to the user and stay, so that reading and writing
 * back a notification does not overwrite them.
 */
export function redactSecret(entity: Entity): Entity {
  const { name, endpoint } = entity;
  if (typeof endpoint !== 'string') return entity;
  if (!String(name).startsWith(NOTIFICATION_NAME_PREFIX) && !TRIGGER_SECRET.test(endpoint)) {
    return entity;
  }
  return { ...entity, endpoint: endpoint.replace(/([?&]secret=)[^&]*/, '$1***') };
}

/** Hides the secrets of trigger webhooks in an answer of any shape. */
export function redactSecrets(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.replace(/([?&]secret=)[0-9a-f]{64}(?![0-9a-f])/g, '$1***');
  }
  if (Array.isArray(value)) return value.map(redactSecrets);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]) => [key, redactSecrets(entry)]),
  );
}

/** Turns entity properties into request parameters. */
export function toParams(properties: Record<string, unknown>): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [key, value] of Object.entries(properties)) {
    if (value === undefined || value === null) continue;
    // A product takes one "discount" parameter per volume discount.
    if (key === 'discount' && Array.isArray(value)) {
      const discounts = value.map(String).filter(Boolean);
      // An empty value clears the discounts; leaving the parameter out would keep them.
      out[key] = discounts.length > 0 ? discounts : '';
    } else if (Array.isArray(value)) {
      out[key] = value.join(',');
    } else {
      out[key] = typeof value === 'object' ? JSON.stringify(value) : String(value);
    }
  }
  return out;
}

const BLOCKED =
  'The request was blocked before it reached the API, for example because a webhook address points to localhost or a private network';
const CHECK_NUMBER = 'Check that the number entered exists';
const CHECK_BASE_URL = 'Check the Base URL of the connection';
const NOT_FOUND = /not found|does not exist/i;

/** The API reports a missing entity as 400 with a message. */
export const isMissing = (error: NetLicensingError) =>
  error.status === 404 || (error.status === 400 && NOT_FOUND.test(error.message));

/** What to do about the statuses whose message alone does not say it. */
function errorHint(status: number, retryAfter?: string): string {
  if (status === 401) return 'Check the API key in the connection';
  if (status === 402) return 'Your NetLicensing plan does not include this operation';
  if (status === 403) return 'The role of the API key does not allow this operation';
  if (status === 429) {
    const wait = retryAfter ? ` Retry after ${retryAfter} seconds` : ' Retry later';
    return `Too many requests in a short time.${wait}; it says nothing about the license`;
  }
  return '';
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function call(send: Send, request: ApiRequest): Promise<Body> {
  const { status, body, retryAfter } = await send(request);
  const parsed = (typeof body === 'string' && body ? safeJson(body) : body) as Body | undefined;
  const infos = parsed?.infos?.info ?? [];
  const failed = infos.find((info) => info.type === 'ERROR');
  if (status >= 400 || failed) {
    const message = (failed ?? infos[0])?.value ?? `NetLicensing request failed (HTTP ${status})`;
    // A 403 without a message comes from the firewall in front of the API, not from a key role.
    // A 404 without a message is not from the API, which also explains its own.
    const hint =
      status === 403 && infos.length === 0
        ? BLOCKED
        : status === 404 && infos.length === 0
          ? CHECK_BASE_URL
          : errorHint(status, retryAfter) ||
          (status === 404 || (status === 400 && NOT_FOUND.test(message)) ? CHECK_NUMBER : '');
    throw new NetLicensingError(hint ? `${message}. ${hint}` : message, status, infos);
  }
  // Delete and transfer answer 204 without content. Anything else that is not a
  // response of the API, such as a sign-in page of a proxy, did nothing.
  const answered = typeof parsed === 'object' && !!(parsed?.infos || parsed?.items);
  if (status !== 204 && !answered) {
    throw new NetLicensingError(
      `The answer (HTTP ${status}) is not from NetLicensing. ${CHECK_BASE_URL}`,
      status,
    );
  }
  return parsed || {};
}

const rawItems = (body: Body, type: string): Item[] =>
  (body.items?.item ?? []).filter((item) => item.type === type);

const itemsOf = (body: Body, type: string): Entity[] => rawItems(body, type).map(toEntity);

/** The values as the API sends them, before they are converted. */
const matches = (item: Item, wanted: Array<[string, string]>) =>
  wanted.every(([name, value]) => item.property?.some((p) => p.name === name && p.value === value));

const encodeFilter = (filter: Record<string, string | number>): string =>
  Object.entries(filter)
    .map(([key, value]) => {
      // ";" separates filters: in a value it could widen the list past its scope.
      if (/[;=]/.test(key) || String(value).includes(';')) {
        throw new Error(`Filter "${key}" must not contain ";"`);
      }
      return `${key}=${String(value)}`;
    })
    .join(';');

/** The form labels of the values an operation cannot do without. */
const PARAM_LABELS: Record<string, string> = {
  productNumber: 'Product',
  productModuleNumber: 'Product Module',
  licenseeNumber: 'Licensee Number',
  sourceLicenseeNumber: 'Source Licensee Number',
  promoCode: 'Promo Code',
  reportName: 'Report',
};

/** The label of the Number field, "Product Module Number" for productModule. */
export const numberLabel = (resource: string) =>
  `${resource.charAt(0).toUpperCase()}${resource.slice(1).replace(/([A-Z])/g, ' $1')} Number`;

function requireParam(value: string | undefined, label: string): string {
  if (!value) {
    throw new Error(`${label} is empty. Enter a value, and check that any mapped value returns one`);
  }
  return value;
}

function validationParams(params: OperationParams): Record<string, string | string[]> {
  const out = toParams({
    // NetLicensing stores any other field as a property of the licensee.
    ...params.properties,
    productNumber: params.productNumber || undefined,
    licenseeName: params.licenseeName || undefined,
    licenseeSecret: params.licenseeSecret || undefined,
    dryRun: params.dryRun || undefined,
    forOfflineUse: params.forOfflineUse || undefined,
  });
  // Modules are numbered: productModuleNumber0, sessionId0, productModuleNumber1, ...
  Object.entries(params.moduleParameters ?? {}).forEach(([moduleNumber, values], index) => {
    if (values['usedQuantity'] && values['reserveQuantity']) {
      throw new Error(`Module "${moduleNumber}": send usedQuantity or reserveQuantity, not both`);
    }
    out[`productModuleNumber${index}`] = moduleNumber;
    for (const [key, value] of Object.entries(values)) out[`${key}${index}`] = value;
  });
  return out;
}

export interface Page {
  items: Entity[];
  totalPages: number;
  /** How many entries the page held before local matching. */
  read: number;
}

async function readPage(
  send: Send,
  { path, type }: ResourceInfo,
  filter: Record<string, string | number>,
  wanted: Array<[string, string]> = [],
): Promise<Page> {
  const params: Record<string, string> =
    Object.keys(filter).length > 0 ? { filter: encodeFilter(filter) } : {};
  const body = await call(send, { method: 'GET', path, params });
  const found = rawItems(body, type);
  return {
    items: found.filter((item) => matches(item, wanted)).map(toEntity),
    totalPages: Number(body.items?.totalpages ?? 1),
    read: found.length,
  };
}

function resourceFor(resource: string, operation: string): ResourceInfo {
  const operations: readonly string[] | undefined = OPERATIONS[resource as Resource];
  if (!operations) throw new Error(`Unknown resource "${resource}"`);
  if (!operations.includes(operation)) {
    throw new Error(`Operation "${operation}" is not supported for resource "${resource}"`);
  }
  return resource === 'utility' ? UTILITY[operation] : RESOURCES[resource];
}

const PAGE_SIZE = 100;

/**
 * The most pages "Return All" reads: 10,000 entities. They are all held in
 * memory until the step is done, and each page is a request against the plan.
 */
export const MAX_PAGES = 100;

export const MAX_RESULTS = MAX_PAGES * PAGE_SIZE;

const PAGING = ['page', 'items', 'sortorder', 'sortdirection'];

/**
 * The filters each list applies, as seen on the live API on 2026-12-22. The API
 * description documents only licenseeNumber, exportSettings and exportAssets for
 * products, licenseeNumber and shopOnly for transactions, and tokenType.
 * NetLicensing ignores any other name and returns every entry, so those are
 * matched here.
 */
const API_FILTERS: Record<string, string[]> = {
  product: ['active', 'licenseeNumber', 'exportSettings', 'exportAssets'],
  productModule: ['active', 'productNumber', 'licenseeNumber'],
  licenseTemplate: ['productNumber', 'productModuleNumber', 'licenseeNumber'],
  licensee: ['active', 'productNumber', 'productModuleNumber', 'licenseeNumber'],
  license: ['active', 'productNumber', 'productModuleNumber', 'licenseeNumber', 'licenseTemplateNumber'],
  transaction: ['productNumber', 'productModuleNumber', 'licenseeNumber', 'licenseTemplateNumber', 'shopOnly'],
  token: ['tokenType'],
  bundle: ['active', 'productNumber', 'licenseeNumber'],
  notification: ['active'],
};

/** One page of a list, counted from 0. */
export async function listPage(
  send: Send,
  resource: string,
  operation: string,
  page: number,
  filter: Record<string, string> = {},
): Promise<Page> {
  const target = resourceFor(resource, operation);
  // The utility lists are not paged.
  if (resource === 'utility') return { ...(await readPage(send, target, {})), totalPages: 1 };
  const applied = [...PAGING, ...(API_FILTERS[resource] ?? [])];
  const entries = Object.entries(filter);
  return await readPage(
    send,
    target,
    {
      ...Object.fromEntries(entries.filter(([name]) => applied.includes(name))),
      page,
      items: PAGE_SIZE,
    },
    entries.filter(([name]) => !applied.includes(name)),
  );
}

/** Reads list pages until the server has no more or the limit is reached. */
export async function listItems(
  send: Send,
  resource: string,
  operation: string,
  filter: Record<string, string> = {},
  limit = Infinity,
): Promise<Entity[]> {
  const all: Entity[] = [];
  for (let page = 0; all.length < limit; page++) {
    // Only local matching gets here: a Limit is at most what these pages hold.
    if (page === MAX_PAGES) {
      throw new Error(
        'Stopped after reading 10,000 entries. Narrow the list with filters for the parent, such as the product.',
      );
    }
    const { items, totalPages, read } = await listPage(send, resource, operation, page, filter);
    if (limit === Infinity && totalPages > MAX_PAGES) {
      throw new Error(
        'Return All stops at 10,000 results, and there are more. Narrow the list with filters, or set a Limit.',
      );
    }
    all.push(...items);
    if (read === 0 || page + 1 >= totalPages) break;
  }
  return all.slice(0, limit);
}

/** Runs any operation except the list ones, see listItems. */
export async function executeOperation(
  send: Send,
  resource: string,
  operation: string,
  params: OperationParams,
): Promise<Entity | Entity[]> {
  const { path, type } = resourceFor(resource, operation);
  const one = async (request: ApiRequest) => itemsOf(await call(send, request), type)[0] ?? {};
  const target = () =>
    `${path}/${encodeURIComponent(requireParam(params.number, numberLabel(resource)))}`;
  const properties = () => toParams(params.properties ?? {});

  // Reading a notification masks secrets; writing the mask back would replace the real one.
  if (
    resource === 'notification' &&
    /[?&]secret=\*\*\*/.test(String(params.properties?.['endpoint']))
  ) {
    throw new Error('The secret in the Endpoint is masked as ***. Enter the whole Endpoint again.');
  }

  switch (operation) {
    case 'get':
      if (resource === 'report') return await report(send, params);
      return await one({ method: 'GET', path: target(), params: {} });
    case 'create': {
      const body = properties();
      const parentName = PARENT_PARAM[resource];
      if (parentName && resource === 'licensee') {
        requireParam(params.parentNumber, PARAM_LABELS[parentName]);
      }
      if (parentName && params.parentNumber) body[parentName] = params.parentNumber;
      if (params.licenseTemplateNumber) body['licenseTemplateNumber'] = params.licenseTemplateNumber;
      return await one({ method: 'POST', path, params: body });
    }
    case 'update':
      return await one({ method: 'POST', path: target(), params: properties() });
    case 'activate':
    case 'deactivate':
      return await one({
        method: 'POST',
        path: target(),
        params: { active: String(operation === 'activate') },
      });
    case 'delete':
      await call(send, {
        method: 'DELETE',
        path: target(),
        params: CASCADING.includes(resource)
          ? { forceCascade: String(params.forceCascade ?? false) }
          : {},
      });
      return { deleted: true };
    case 'validate': {
      const body = await call(send, {
        method: 'POST',
        path: `${target()}/validate`,
        params: validationParams(params),
      });
      const validations = Object.fromEntries(
        itemsOf(body, 'ProductModuleValidation').map((v) => [String(v['productModuleNumber']), v]),
      );
      const [licensee] = itemsOf(body, 'Licensee');
      const infos = body.infos?.info ?? [];
      return {
        ...(licensee ? { licensee } : {}),
        validations,
        ttl: body.ttl,
        ...(infos.length > 0 ? { infos } : {}),
      };
    }
    case 'transfer':
      await call(send, {
        method: 'POST',
        path: `${target()}/transfer`,
        params: {
          sourceLicenseeNumber: requireParam(
            params.sourceLicenseeNumber,
            PARAM_LABELS['sourceLicenseeNumber'],
          ),
        },
      });
      return { success: true };
    case 'obtain': {
      const body = await call(send, {
        method: 'POST',
        path: `${target()}/obtain`,
        params: toParams({
          licenseeNumber: requireParam(params.licenseeNumber, PARAM_LABELS['licenseeNumber']),
          transactionNumber: params.transactionNumber || undefined,
        }),
      });
      return itemsOf(body, 'License');
    }
    case 'resolveDiscount': {
      const promoCode = encodeURIComponent(
        requireParam(params.promoCode, PARAM_LABELS['promoCode']),
      );
      const body = await call(send, {
        method: 'POST',
        path: `${target()}/discount/${promoCode}/resolve`,
        params: toParams({ cartTotal: params.cartTotal || undefined }),
      });
      return itemsOf(body, 'LicenseTemplate')[0] ?? {};
    }
    case 'sendOrderConfirmation':
      await call(send, {
        method: 'GET',
        path: `${target()}/sendorderconfirmation`,
        params: {},
        once: true,
      });
      return { success: true };
    case 'renderPricingTable': {
      const response = await send({
        method: 'GET',
        path: 'licensingmodel/PricingTable/render',
        params: { productModuleNumber: requireParam(params.number, numberLabel(resource)) },
        accept: 'text/html',
      });
      if (response.status >= 400) {
        const reason =
          errorHint(response.status, response.retryAfter) ||
          'The module must exist and use the PricingTable model';
        throw new NetLicensingError(
          `No pricing table (HTTP ${response.status}). ${reason}`,
          response.status,
        );
      }
      const html = String(response.body);
      // The container of the table, see https://netlicensing.io/wiki/pricing-table
      if (!html.includes('nlic-pricing-table')) {
        throw new NetLicensingError(
          `The answer (HTTP ${response.status}) is not a pricing table of NetLicensing. ${CHECK_BASE_URL}`,
          response.status,
        );
      }
      return { html };
    }
    default:
      throw new Error(`Operation "${operation}" is not implemented`);
  }
}

/** A chart is a list of named series, each holding its points as a JSON string. */
async function report(send: Send, params: OperationParams): Promise<Entity> {
  const name = encodeURIComponent(requireParam(params.reportName, PARAM_LABELS['reportName']));
  const filter = params.filter ?? {};
  const body = await call(send, {
    method: 'GET',
    path: `reporting/${name}`,
    params: Object.keys(filter).length > 0 ? { filter: encodeFilter(filter) } : {},
  });
  const series: Entity = {};
  let properties: Entity = {};
  for (const list of body.items?.item?.[0]?.list ?? []) {
    const values = toEntity(list);
    if (list.name === 'Properties') properties = values;
    else series[list.name ?? 'data'] = safeJson(String(values['data'])) ?? values['data'];
  }
  return { report: params.reportName, ...properties, series };
}

const isBlank = (value: unknown) =>
  value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length);

/** Drops the fields a form leaves empty, so that an update only changes what was entered. */
export function compact(values: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(values).filter(([, value]) => !isBlank(value)));
}

/**
 * Combines typed fields and custom properties into entity properties. A typed
 * field wins over a custom property. A custom property with an empty value is
 * sent, which is how a field is cleared.
 */
export function buildProperties(
  operation: string,
  resource: string,
  typed: Record<string, unknown>,
  custom: Record<string, unknown> = {},
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  // NetLicensing documents true as the default; it is sent so that a new entity does not depend on it.
  const needsActive = [
    'product',
    'productModule',
    'licenseTemplate',
    'licensee',
    'license',
    'transaction',
    'bundle',
  ];
  if (operation === 'create' && needsActive.includes(resource)) out['active'] = true;
  for (const [name, value] of Object.entries(custom)) {
    if (name) out[name] = value ?? '';
  }
  Object.assign(out, compact(typed));
  // A blank row of Volume Discounts is not an instruction to remove them all.
  if (Array.isArray(out['discount'])) {
    const rows = out['discount'].filter((row) => !isBlank(row));
    if (rows.length > 0) out['discount'] = rows;
    else delete out['discount'];
  }
  // The API name has a dot, which a form field name should not carry.
  if ('paypalSubject' in out) {
    out['paypal.subject'] = out['paypalSubject'];
    delete out['paypalSubject'];
  }
  const templates = out['licenseTemplateNumbers'];
  if (typeof templates === 'string') {
    out['licenseTemplateNumbers'] = templates
      .split(',')
      .map((n) => n.trim())
      .filter(Boolean);
  }
  return out;
}

export function groupModuleParameters(
  entries: Array<{ moduleNumber?: string; name?: string; value?: string }>,
): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  for (const { moduleNumber, name, value } of entries) {
    if (!moduleNumber || !name) {
      // A row without a value is an unused row; one with a value must not vanish.
      if ((value ?? '') === '') continue;
      throw new Error('A module parameter needs a Module Number and a Parameter Name');
    }
    const given = (out[moduleNumber] ??= {});
    if (name in given) {
      throw new Error(`Module "${moduleNumber}" has the parameter "${name}" twice`);
    }
    given[name] = value ?? '';
  }
  return out;
}
