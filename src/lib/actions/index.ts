/**
 * One action per NetLicensing operation, generated from OPERATIONS. Action
 * names are stored in users' flows: never rename a released one.
 */
import { createAction, Property, type InputPropertyMap } from '@activepieces/pieces-framework';
import { CASCADING, numberLabel, OPERATIONS, redactSecret, type Entity } from '../api/netlicensing';
import { netLicensingAuth, sendFor } from '../auth';
import { entityDropdown } from '../common/dropdowns';
import { createFields, tokenTypes, updateFields } from '../common/fields';
import { runList, runOperation } from './run';

const NOUNS: Record<string, [singular: string, plural: string]> = {
  product: ['Product', 'Products'],
  productModule: ['Product Module', 'Product Modules'],
  licenseTemplate: ['License Template', 'License Templates'],
  licensee: ['Licensee', 'Licensees'],
  license: ['License', 'Licenses'],
  bundle: ['Bundle', 'Bundles'],
  token: ['Token', 'Tokens'],
  transaction: ['Transaction', 'Transactions'],
  notification: ['Notification', 'Notifications'],
  paymentMethod: ['Payment Method', 'Payment Methods'],
};

const snake = (value: string) =>
  value.replace(/ /g, '_').replace(/([a-z])([A-Z])/g, '$1_$2').toLowerCase();

const SPECIAL: Record<string, [name: string, displayName: string, description: string]> = {
  'licensee:validate': [
    'validate_licensee',
    'Validate Licensee',
    'Check what a customer is allowed to use',
  ],
  'licensee:transfer': [
    'transfer_licenses',
    'Transfer Licenses',
    'Move the licenses of another licensee to this one. NetLicensing then deletes that other licensee',
  ],
  'bundle:obtain': [
    'obtain_bundle',
    'Obtain Bundle',
    'Create the licenses of a bundle for a licensee',
  ],
  'product:resolveDiscount': [
    'resolve_promo_code',
    'Resolve Promo Code',
    'Find the discount a promo code gives',
  ],
  'productModule:renderPricingTable': [
    'render_pricing_table',
    'Render Pricing Table',
    'Get the HTML pricing table of a PricingTable module',
  ],
  'transaction:sendOrderConfirmation': [
    'send_order_confirmation',
    'Send Order Confirmation',
    'E-mail the order confirmation of a transaction. Sends a real e-mail',
  ],
  'report:get': ['get_report', 'Get Report', 'Get the data of a chart report'],
  'utility:listCountries': [
    'list_countries',
    'List Countries',
    'List countries with their VAT rates',
  ],
  'utility:listCurrencies': ['list_currencies', 'List Currencies', 'List the supported currencies'],
  'utility:listLicenseTypes': [
    'list_license_types',
    'List License Types',
    'List the license types NetLicensing supports',
  ],
  'utility:listLicensingModels': [
    'list_licensing_models',
    'List Licensing Models',
    'List the licensing models NetLicensing supports',
  ],
  'licensee:activate': ['activate_licensee', 'Activate Licensee', 'Unblock a customer'],
  'licensee:deactivate': [
    'deactivate_licensee',
    'Deactivate Licensee',
    'Block a customer: no validation and no new licenses',
  ],
  'license:activate': [
    'activate_license',
    'Activate License',
    'Count a deactivated license in validation again',
  ],
  'license:deactivate': [
    'deactivate_license',
    'Deactivate License',
    'Revoke a license without deleting it',
  ],
};

/** Lowest API key role per endpoint, as the REST API reference lists it. */
function requiredRole(resource: string, operation: string): string | undefined {
  const read = ['get', 'list'].includes(operation);
  switch (resource) {
    case 'product':
      return read || operation === 'resolveDiscount' ? 'Licensee' : 'Maintenance';
    case 'productModule':
    case 'licenseTemplate':
      return read || operation === 'renderPricingTable' ? 'Analytics' : 'Maintenance';
    case 'licensee':
      if (operation === 'list') return 'Analytics';
      return ['get', 'validate', 'transfer'].includes(operation) ? 'Licensee' : 'Operation';
    case 'license':
      return read ? 'Licensee' : 'Operation';
    case 'bundle':
      if (read) return 'Analytics';
      return ['create', 'update'].includes(operation) ? 'Maintenance' : 'Operation';
    case 'token':
      return operation === 'create' ? 'Licensee' : 'Admin';
    case 'transaction':
      return read || operation === 'sendOrderConfirmation' ? 'Analytics' : 'Admin';
    case 'notification':
    case 'paymentMethod':
      return 'Admin';
    case 'utility':
    case 'report':
      return 'Analytics';
    default:
      return undefined;
  }
}

function describe(resource: string, operation: string) {
  const special = SPECIAL[`${resource}:${operation}`];
  let [name, displayName, description] = special ?? ['', '', ''];
  if (!special) {
    const [singular, plural] = NOUNS[resource];
    const noun = operation === 'list' ? plural : singular;
    const verb = operation.charAt(0).toUpperCase() + operation.slice(1);
    name = `${operation}_${snake(noun)}`;
    displayName = `${verb} ${noun}`;
    const lower = noun.toLowerCase();
    description = {
      create: `Create a new ${lower}`,
      delete: `Delete a ${lower} permanently`,
      get: `Get one ${lower} by its number`,
      list: `List ${lower}, with optional filters`,
      update: `Change fields of a ${lower}. Empty fields keep their value`,
    }[operation] as string;
  }
  const role = requiredRole(resource, operation);
  let roleText = role ? ` API key role: ${role} or higher.` : '';
  if (resource === 'token' && operation === 'create') {
    roleText = ' API key role: Licensee or higher for Shop and Action tokens, Admin for the others.';
  }
  const keyText =
    resource === 'token' && operation !== 'delete'
      ? ' The number of an API Key token is the key, and the run history keeps it.'
      : '';
  return { name, displayName, description: `${description}.${roleText}${keyText}` };
}

/**
 * Kept from AI agents: these hand out or return keys, decide where data and
 * payments go, or destroy records.
 */
const humanOnly = (resource: string, operation: string) =>
  resource === 'token' ||
  operation === 'delete' ||
  operation === 'transfer' ||
  (resource === 'notification' && (operation === 'create' || operation === 'update')) ||
  (resource === 'paymentMethod' && operation === 'update');

/** Whether repeating the call leaves the account in the same state. */
const IDEMPOTENT = [
  'get',
  'list',
  'update',
  'activate',
  'deactivate',
  'resolveDiscount',
  'renderPricingTable',
  'listCountries',
  'listCurrencies',
  'listLicenseTypes',
  'listLicensingModels',
];

const target = (resource: string) => {
  const displayName = numberLabel(resource);
  // Token numbers of API keys are the secret itself, so tokens are not offered in a list.
  return resource === 'token'
    ? Property.ShortText({ displayName, required: true })
    : entityDropdown(resource, { displayName, required: true });
};

const customProperties = (description?: string) =>
  Property.Object({ displayName: 'Custom Properties', description, required: false });

const PARENTS: Record<string, [parent: string, label: string]> = {
  licensee: ['product', 'Product'],
  productModule: ['product', 'Product'],
  licenseTemplate: ['productModule', 'Product Module'],
  license: ['licensee', 'Licensee'],
};

function createProps(resource: string): InputPropertyMap {
  const parent = PARENTS[resource];
  return {
    ...(parent
      ? { parentNumber: entityDropdown(parent[0], { displayName: parent[1], required: true }) }
      : {}),
    ...(resource === 'license'
      ? {
          licenseTemplateNumber: entityDropdown('licenseTemplate', {
            displayName: 'License Template',
            required: true,
          }),
        }
      : {}),
    ...createFields[resource](),
    customProperties: customProperties(),
  };
}

const SCOPE_FILTERS: Record<string, () => InputPropertyMap> = {
  licensee: () => ({
    productNumber: entityDropdown('product', { displayName: 'Product', required: false }),
  }),
  productModule: () => ({
    productNumber: entityDropdown('product', { displayName: 'Product', required: false }),
  }),
  licenseTemplate: () => ({
    productModuleNumber: entityDropdown('productModule', {
      displayName: 'Product Module',
      required: false,
    }),
  }),
  license: () => ({
    licenseeNumber: entityDropdown('licensee', { displayName: 'Licensee', required: false }),
  }),
  transaction: () => ({
    licenseeNumber: entityDropdown('licensee', { displayName: 'Licensee', required: false }),
    shopOnly: Property.Checkbox({
      displayName: 'Shop Only',
      description: 'Return only transactions made in the NetLicensing Shop',
      required: false,
      defaultValue: false,
    }),
  }),
  token: () => ({
    tokenType: Property.StaticDropdown<string>({
      displayName: 'Token Type',
      required: false,
      options: { options: tokenTypes.map(([label, value]) => ({ label, value })) },
    }),
  }),
};

function listProps(resource: string): InputPropertyMap {
  return {
    returnAll: Property.Checkbox({
      displayName: 'Return All',
      description: 'Return every result, up to 10,000. Ignores Limit.',
      required: false,
      defaultValue: false,
    }),
    limit: Property.Number({
      displayName: 'Limit',
      description: 'At most 10,000',
      required: false,
      defaultValue: 50,
    }),
    ...(SCOPE_FILTERS[resource]?.() ?? {}),
    customFilters: Property.Object({
      displayName: 'Custom Filters',
      description:
        'Name and value pairs. NetLicensing applies only a few, such as active; this step matches the others itself, reading the list 100 entries at a time.',
      required: false,
    }),
    // Transactions are always sorted newest first.
    ...(resource === 'transaction'
      ? {}
      : {
          sortorder: Property.ShortText({
            displayName: 'Sort By',
            description: 'Property to sort by, such as number. NetLicensing rejects a property it cannot sort by.',
            required: false,
          }),
          sortdirection: Property.StaticDropdown<string>({
            displayName: 'Sort Direction',
            required: false,
            options: {
              options: [
                { label: 'Ascending', value: 'ASC' },
                { label: 'Descending', value: 'DESC' },
              ],
            },
          }),
        }),
  };
}

function validateProps(): InputPropertyMap {
  return {
    // Free text: with auto-create the licensee may not exist yet.
    targetNumber: Property.ShortText({ displayName: 'Licensee Number', required: true }),
    productNumber: entityDropdown('product', {
      displayName: 'Product',
      description: 'Required only when licensee auto-create is enabled for the product',
      required: false,
    }),
    licenseeName: Property.ShortText({ displayName: 'Licensee Name', required: false }),
    licenseeSecret: Property.ShortText({
      displayName: 'Licensee Secret',
      description: 'Deprecated by NetLicensing, which stores it as a property of the licensee',
      required: false,
    }),
    moduleParameters: Property.Array({
      displayName: 'Module Parameters',
      description:
        'Input some licensing models need. Floating: Session ID and Action. Node-Locked: Node Secret. Pay-per-Use: Used or Reserve Quantity.',
      required: false,
      properties: {
        moduleNumber: Property.ShortText({ displayName: 'Module Number', required: false }),
        name: Property.StaticDropdown<string>({
          displayName: 'Parameter Name',
          required: false,
          options: {
            options: [
              { label: 'Action (Floating: checkOut or checkIn)', value: 'action' },
              { label: 'Max Checkout Validity (Floating, seconds)', value: 'maxCheckoutValidity' },
              { label: 'Node Secret (Node-Locked)', value: 'nodeSecret' },
              { label: 'Reserve Quantity (Pay-per-Use)', value: 'reserveQuantity' },
              { label: 'Session ID (Floating)', value: 'sessionId' },
              { label: 'Used Quantity (Pay-per-Use)', value: 'usedQuantity' },
            ],
          },
        }),
        value: Property.ShortText({ displayName: 'Value', required: false }),
      },
    }),
    dryRun: Property.Checkbox({
      displayName: 'Dry Run',
      description:
        'Check without starting trials or using sessions or quota. An unknown licensee is still created if Product allows it.',
      required: false,
      defaultValue: false,
    }),
    forOfflineUse: Property.Checkbox({
      displayName: 'For Offline Use',
      description:
        'Prepare the response for offline validation. NetLicensing signs only XML, so this output has no signature to verify.',
      required: false,
      defaultValue: false,
    }),
    customProperties: customProperties('Stored as properties of the licensee'),
  };
}

function propsFor(resource: string, operation: string): InputPropertyMap {
  switch (operation) {
    case 'create':
      return createProps(resource);
    case 'update':
      return {
        targetNumber: target(resource),
        ...updateFields[resource](),
        customProperties: customProperties('An empty value clears the property'),
      };
    case 'list':
      return listProps(resource);
    case 'validate':
      return validateProps();
    case 'get':
      if (resource === 'report') {
        return {
          reportName: Property.StaticDropdown<string, true>({
            displayName: 'Report',
            required: true,
            defaultValue: 'requests-day',
            options: {
              options: [
                { label: 'Licenses and Revenue per Day', value: 'licenses-revenue-day' },
                { label: 'Requests per Day', value: 'requests-day' },
                { label: 'Revenue per License Type', value: 'revenue-license-type' },
              ],
            },
          }),
          reportFilters: Property.Object({
            displayName: 'Report Filters',
            description: 'Such as start, end and unit',
            required: false,
          }),
        };
      }
      return { targetNumber: target(resource) };
    case 'delete':
      return {
        targetNumber: target(resource),
        ...(CASCADING.includes(resource)
          ? {
              forceCascade: Property.Checkbox({
                displayName: 'Force Cascade',
                description:
                  'Also delete what depends on it, for example the licenses of a licensee. This cannot be undone.',
                required: false,
                defaultValue: false,
              }),
            }
          : {}),
      };
    case 'transfer':
      return {
        targetNumber: target(resource),
        sourceLicenseeNumber: Property.ShortText({
          displayName: 'Source Licensee Number',
          description:
            'Licensee whose licenses move to the one above. It must be marked for transfer and belong to the same product. NetLicensing then deletes that licensee.',
          required: true,
        }),
      };
    case 'obtain':
      return {
        targetNumber: target(resource),
        licenseeNumber: Property.ShortText({
          displayName: 'Licensee Number',
          description: 'Licensee obtaining the bundle',
          required: true,
        }),
        transactionNumber: Property.ShortText({
          displayName: 'Transaction Number',
          description: 'Existing transaction to link the licenses to',
          required: false,
        }),
      };
    case 'resolveDiscount':
      return {
        targetNumber: target(resource),
        promoCode: Property.ShortText({ displayName: 'Promo Code', required: true }),
        cartTotal: Property.ShortText({
          displayName: 'Cart Total',
          description: 'For example 49.90. Some discounts apply only from a minimum cart total.',
          required: false,
        }),
      };
    case 'activate':
    case 'deactivate':
    case 'renderPricingTable':
    case 'sendOrderConfirmation':
      return { targetNumber: target(resource) };
    default:
      return {};
  }
}

const isList = (operation: string) => operation.startsWith('list');

function build(resource: string, operation: string) {
  const { name, displayName, description } = describe(resource, operation);
  return createAction({
    auth: netLicensingAuth,
    name,
    displayName,
    description,
    audience: humanOnly(resource, operation) ? 'human' : 'both',
    aiMetadata: { description, idempotent: IDEMPOTENT.includes(operation) },
    props: propsFor(resource, operation),
    async run({ auth, propsValue }) {
      const send = sendFor(auth);
      const values = propsValue as Record<string, unknown>;
      const result = isList(operation)
        ? await runList(send, resource, operation, values)
        : await runOperation(send, resource, operation, values);
      if (resource !== 'notification') return result;
      return Array.isArray(result) ? result.map(redactSecret) : redactSecret(result as Entity);
    },
  });
}

export const operationActions = Object.entries(OPERATIONS).flatMap(([resource, operations]) =>
  operations.map((operation: string) => build(resource, operation)),
);
