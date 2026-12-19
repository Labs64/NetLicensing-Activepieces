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
  NetLicensingError,
  NOTIFICATION_NAME_PREFIX,
  type Entity,
  type Send,
} from '../api/netlicensing';
import { netLicensingAuth, sendFor } from '../auth';
import { events } from '../common/fields';

export const STORE_KEY = 'netlicensing_notification';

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

/** The API reports a missing entity as 400 or 404. */
export async function removeNotification(send: Send, number: string): Promise<void> {
  try {
    await executeOperation(send, 'notification', 'delete', { number });
  } catch (error) {
    if (!(error instanceof NetLicensingError && [400, 404].includes(error.status))) throw error;
  }
}

export async function registerNotification(
  send: Send,
  flowId: string,
  webhookUrl: string,
  wanted: unknown[],
): Promise<Registration> {
  const secret = randomBytes(32).toString('hex');
  let created: Entity;
  try {
    created = (await executeOperation(send, 'notification', 'create', {
      properties: {
        name: `${NOTIFICATION_NAME_PREFIX}${flowId}`,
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

/** The standard payload's event, or a plain event field of a custom one. */
function eventName(body: Record<string, unknown>): string | undefined {
  const entities = body['entities'] as { Event?: Array<{ name?: unknown }> } | undefined;
  const found = [entities?.Event?.[0]?.name, body['event'], body['eventType'], body['type']];
  return found.find((value): value is string => typeof value === 'string' && value !== '');
}

export interface Delivery {
  body: unknown;
  headers: Record<string, string>;
  queryParams: Record<string, string>;
}

/** The flow runs for one delivery: an empty list means it does not. */
export function readDelivery(payload: Delivery, secret: string, wanted: unknown[]) {
  const { secret: received, ...query } = payload.queryParams;
  if (!secretMatches(received, secret)) return [];
  const body = (payload.body ?? {}) as Record<string, unknown>;
  const event = eventName(body);
  if (event && wanted.length > 0 && !wanted.includes(event)) return [];
  return [
    {
      event: event ?? null,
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
    'Fires when NetLicensing sends an event, such as a new license. Needs an API key with the Admin role and a public HTTPS address.',
  aiMetadata: {
    description:
      'Fires when NetLicensing reports one of the chosen events: a new licensee, a new license, a changed warning level or a processed payment transaction. Each run carries one event with the notification body.',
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
    const stale = await context.store.get<Registration>(STORE_KEY);
    if (stale) {
      await removeNotification(send, stale.number);
      await context.store.delete(STORE_KEY);
    }
    const registration = await registerNotification(
      send,
      context.flows.current.id,
      context.webhookUrl,
      context.propsValue.events,
    );
    await context.store.put(STORE_KEY, registration);
  },
  async onDisable(context) {
    const registration = await context.store.get<Registration>(STORE_KEY);
    if (!registration) return;
    await removeNotification(sendFor(context.auth), registration.number);
    await context.store.delete(STORE_KEY);
  },
  async run(context) {
    const registration = await context.store.get<Registration>(STORE_KEY);
    return readDelivery(
      context.payload as Delivery,
      registration?.secret ?? '',
      context.propsValue.events,
    );
  },
});
