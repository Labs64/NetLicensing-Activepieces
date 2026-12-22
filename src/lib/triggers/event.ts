/**
 * Receives NetLicensing webhook notifications.
 *
 * Enabling the flow registers a Notification with a random secret in the
 * endpoint URL; requests without that secret are ignored. The secret is in the
 * URL because NetLicensing sends no custom headers and does not sign its
 * notifications. https://netlicensing.io/wiki/notifications
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { createTrigger, Property, TriggerStrategy } from '@activepieces/pieces-framework';
import {
  executeOperation,
  isMissing,
  NetLicensingError,
  NOTIFICATION_NAME_PREFIX,
  type Entity,
  type Send,
} from '../api/netlicensing';
import { netLicensingAuth, sendFor } from '../auth';
import { events } from '../common/fields';

export const STORE_KEY = 'netlicensing_notification';
/**
 * The test of a trigger in the editor shares the store of the published flow, so it keeps its
 * own registration: it must not replace or remove the one that the published flow depends on.
 */
export const TEST_STORE_KEY = 'netlicensing_notification_test';

/** Activepieces delivers a test to `<flow>/test` and a published flow to `<flow>`. */
export function isTestUrl(webhookUrl: string): boolean {
  try {
    return new URL(webhookUrl).pathname.replace(/\/+$/, '').endsWith('/test');
  } catch {
    return false;
  }
}

const storeKeyFor = (webhookUrl: string) => (isTestUrl(webhookUrl) ? TEST_STORE_KEY : STORE_KEY);

export interface Registration {
  number: string;
  secret: string;
}

/** The standard payload, which names the event in entities.Event[0].name. */
const PAYLOAD = '{$}';

export function webhookEndpoint(url: string, secret: string): string {
  const endpoint = new URL(url);
  endpoint.searchParams.set('secret', secret);
  return endpoint.toString();
}

/** A notification that is gone already is fine; any other failure is not. */
export async function removeNotification(send: Send, number: string): Promise<void> {
  try {
    await executeOperation(send, 'notification', 'delete', { number });
  } catch (error) {
    if (!(error instanceof NetLicensingError && isMissing(error))) throw error;
  }
}

export async function registerNotification(
  send: Send,
  flowId: string,
  webhookUrl: string,
  wanted: unknown[],
): Promise<Registration> {
  const test = isTestUrl(webhookUrl);
  if (wanted.length === 0) throw new Error('Select at least one event');
  const secret = randomBytes(32).toString('hex');
  let created: Entity;
  try {
    created = (await executeOperation(send, 'notification', 'create', {
      properties: {
        name: `${NOTIFICATION_NAME_PREFIX}${flowId}${test ? ' (test)' : ''}`,
        protocol: 'WEBHOOK',
        events: wanted,
        endpoint: webhookEndpoint(webhookUrl, secret),
        payload: PAYLOAD,
      },
    })) as Entity;
  } catch (error) {
    throw new Error(
      `Could not register the webhook: ${(error as Error).message}. The trigger needs an API key with the Admin role, and a public HTTPS address of your Activepieces.`,
    );
  }
  if (!created['number']) {
    throw new Error(
      'NetLicensing did not return a notification number, so the webhook is not registered',
    );
  }
  return { number: String(created['number']), secret };
}

function secretMatches(received: unknown, expected: string): boolean {
  if (typeof received !== 'string' || !expected) return false;
  const a = Buffer.from(received);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Where the standard payload names the event. */
function eventName(body: Record<string, unknown>): unknown {
  const entities = body['entities'] as { Event?: Array<{ name?: unknown }> } | undefined;
  return entities?.Event?.[0]?.name;
}

export interface Delivery {
  body: unknown;
  headers: Record<string, string>;
  queryParams: Record<string, string>;
}

/** The flow runs for one delivery: an empty list means it does not. */
export function readDelivery(payload: Delivery, secrets: string | string[], wanted: unknown[]) {
  const { secret: received, ...query } = payload.queryParams;
  // Every secret is compared, so that the time taken does not tell which one is stored.
  const matching = [secrets].flat().filter((secret) => secretMatches(received, secret));
  if (matching.length === 0) return [];
  const body = (payload.body ?? {}) as Record<string, unknown>;
  const event = eventName(body);
  if (!wanted.includes(event)) return [];
  return [
    {
      event,
      body,
      headers: payload.headers,
      query,
      receivedAt: new Date().toISOString(),
    },
  ];
}

export const netLicensingEvent = createTrigger({
  auth: netLicensingAuth,
  name: 'netlicensing_event',
  displayName: 'New Event',
  description:
    'Fires when NetLicensing sends an event, such as a new license. It may not send Licensee Created for licensees created through its API. Needs an API key with the Admin role and a public HTTPS address.',
  aiMetadata: {
    description:
      'Fires when NetLicensing reports one of the chosen events: a new licensee, a new license, a changed warning level or a processed payment transaction. NetLicensing may not report licensees created through its API. Each run carries one event with the notification body.',
  },
  type: TriggerStrategy.WEBHOOK,
  props: {
    events: Property.StaticMultiSelectDropdown({
      displayName: 'Events',
      required: true,
      defaultValue: ['LICENSE_CREATED'],
      options: { options: events.map(([label, value]) => ({ label, value })) },
    }),
  },
  sampleData: {
    event: 'LICENSE_CREATED',
    body: {
      entities: {
        Event: [{ name: 'LICENSE_CREATED' }],
      },
    },
    headers: { 'content-type': 'application/json' },
    query: {},
    receivedAt: '2026-01-01T00:00:00.000Z',
  },
  async onEnable(context) {
    const send = sendFor(context.auth);
    const key = storeKeyFor(context.webhookUrl);
    const stale = await context.store.get<Registration>(key);
    if (stale) {
      await removeNotification(send, stale.number);
      await context.store.delete(key);
    }
    const registration = await registerNotification(
      send,
      context.flows.current.id,
      context.webhookUrl,
      context.propsValue.events,
    );
    await context.store.put(key, registration);
  },
  async onDisable(context) {
    const key = storeKeyFor(context.webhookUrl);
    const registration = await context.store.get<Registration>(key);
    if (!registration) return;
    await removeNotification(sendFor(context.auth), registration.number);
    await context.store.delete(key);
  },
  async run(context) {
    // A delivery belongs to the published flow or to a test, and each has its own secret.
    const registrations = await Promise.all(
      [STORE_KEY, TEST_STORE_KEY].map((key) => context.store.get<Registration>(key)),
    );
    return readDelivery(
      context.payload as Delivery,
      registrations.map((registration) => registration?.secret ?? ''),
      context.propsValue.events,
    );
  },
});
