import { PropertyType } from '@activepieces/pieces-framework';
import { vi } from 'vitest';
import { http } from '../src/lib/api/https';

export const AUTH = { type: 'CUSTOM_AUTH', props: { apiKey: 'test-key' } };

export interface Sent {
  method: string;
  /** Path below the default base URL. */
  path: string;
  query: Record<string, string>;
  form: Record<string, string[]>;
  headers: Record<string, string>;
}

export interface Reply {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
}

/** Replaces the HTTP client; each request takes the next reply, the last one repeats. */
export function fakeFetch(...replies: Reply[]): Sent[] {
  const sent: Sent[] = [];
  vi.spyOn(http, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(input);
    const form: Record<string, string[]> = {};
    for (const [k, v] of new URLSearchParams((init.body as string) ?? '')) (form[k] ??= []).push(v);
    sent.push({
      method: init.method as string,
      path: url.pathname.replace('/core/v2/rest/', ''),
      query: Object.fromEntries(url.searchParams),
      form,
      headers: init.headers as Record<string, string>,
    });
    const { status = 200, body = { infos: { info: [] } }, headers } = replies[sent.length - 1] ?? replies.at(-1) ?? {};
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return new Response(status === 204 ? null : text, { status, headers });
  });
  return sent;
}

export const item = (type: string, properties: Record<string, string>) => ({
  type,
  property: Object.entries(properties).map(([name, value]) => ({ name, value })),
});

export const items = (list: unknown[], totalpages = 1) => ({
  items: { item: list, totalpages: String(totalpages) },
});

export const error = (value: string) => ({ infos: { info: [{ type: 'ERROR', value }] } });

/** The values the Activepieces form sends for fields nobody touched. */
export function untouched(props: Record<string, { type: PropertyType; defaultValue?: unknown }>) {
  return Object.fromEntries(
    Object.entries(props).map(([key, { type, defaultValue }]) => {
      const empty: Partial<Record<PropertyType, unknown>> = {
        [PropertyType.CHECKBOX]: false,
        [PropertyType.ARRAY]: [],
        [PropertyType.OBJECT]: {},
        [PropertyType.MULTI_SELECT_DROPDOWN]: [],
        [PropertyType.STATIC_MULTI_SELECT_DROPDOWN]: [],
        [PropertyType.SHORT_TEXT]: '',
        [PropertyType.LONG_TEXT]: '',
      };
      return [key, defaultValue ?? empty[type]];
    }),
  );
}
