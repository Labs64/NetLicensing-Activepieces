/** Turns the values of an action form into a NetLicensing request. */
import {
  buildProperties,
  compact,
  executeOperation,
  groupModuleParameters,
  listItems,
  type Send,
} from '../api/netlicensing';

type Values = Record<string, unknown>;

const DEFAULT_LIMIT = 50;

const str = (value: unknown) => (value ? String(value) : undefined);
const record = (value: unknown) => (value ?? {}) as Values;

/** Form values that address the request and are not entity properties. */
const NOT_PROPERTIES = ['auth', 'targetNumber', 'parentNumber', 'customProperties', 'clearDiscounts'];

export async function runList(send: Send, resource: string, operation: string, values: Values) {
  if (resource === 'utility') return await listItems(send, resource, operation);
  const { returnAll, limit, customFilters, ...scope } = values;
  delete scope['auth'];
  if (scope['shopOnly'] !== true) delete scope['shopOnly'];
  const filter = Object.fromEntries(
    Object.entries(compact({ ...record(customFilters), ...compact(scope) })).map(([key, value]) => [
      key,
      String(value),
    ]),
  );
  const max = returnAll ? Infinity : Number(limit ?? DEFAULT_LIMIT);
  if (!(max >= 1)) throw new Error('Limit must be 1 or more');
  return await listItems(send, resource, operation, filter, max);
}

export async function runOperation(send: Send, resource: string, operation: string, values: Values) {
  let properties: Values | undefined;
  if (operation === 'create' || operation === 'update') {
    const typed = Object.fromEntries(
      Object.entries(values).filter(([key]) => !NOT_PROPERTIES.includes(key)),
    );
    properties = buildProperties(operation, resource, typed, record(values['customProperties']));
    if (values['clearDiscounts']) properties['discount'] = [];
  } else if (operation === 'validate') {
    properties = buildProperties(operation, resource, {}, record(values['customProperties']));
  }

  return await executeOperation(send, resource, operation, {
    number: str(values['targetNumber']),
    parentNumber: str(values['parentNumber']),
    properties,
    forceCascade: values['forceCascade'] === true,
    sourceLicenseeNumber: str(values['sourceLicenseeNumber']),
    licenseeNumber: str(values['licenseeNumber']),
    transactionNumber: str(values['transactionNumber']),
    promoCode: str(values['promoCode']),
    cartTotal: str(values['cartTotal']),
    reportName: str(values['reportName']),
    filter: Object.fromEntries(
      Object.entries(compact(record(values['reportFilters']))).map(([k, v]) => [k, String(v)]),
    ),
    productNumber: str(values['productNumber']),
    licenseeName: str(values['licenseeName']),
    licenseeSecret: str(values['licenseeSecret']),
    dryRun: values['dryRun'] === true,
    forOfflineUse: values['forOfflineUse'] === true,
    moduleParameters: groupModuleParameters(
      (values['moduleParameters'] ?? []) as Parameters<typeof groupModuleParameters>[0],
    ),
  });
}
