/**
 * Sends API requests with the client of `https.ts`, which verifies the server's
 * certificate: the API key travels with every request. The Activepieces
 * `httpClient` is not used because it turns verification off for the process.
 */
import { http } from './https';
import type { Send } from './netlicensing';

export const DEFAULT_BASE_URL = 'https://go.netlicensing.io/core/v2/rest';

export interface Connection {
  apiKey: string;
  baseUrl?: string;
  allowHttp?: boolean;
}

const TIMEOUT_MS = 30_000;
const ATTEMPTS = 3;
const MAX_WAIT_SECONDS = 30;
const UNAVAILABLE = [502, 503, 504];

export function baseUrlOf({ baseUrl, allowHttp }: Pick<Connection, 'baseUrl' | 'allowHttp'>): string {
  const url = (baseUrl ?? '').trim().replace(/\/+$/, '') || DEFAULT_BASE_URL;
  // The address is not repeated in these messages: it may hold a password.
  if (!URL.canParse(url)) throw new Error('The Base URL is not a valid URL');
  const { protocol, username, password } = new URL(url);
  if (username || password || /[?#]/.test(url)) {
    throw new Error('The Base URL cannot hold a user name, a password, "?" or "#"');
  }
  if (protocol === 'https:' || (protocol === 'http:' && allowHttp)) return url;
  if (protocol === 'http:') {
    throw new Error(
      'The Base URL uses http, which sends the API key unencrypted. Use https, or turn on "Allow Unencrypted HTTP" in the connection.',
    );
  }
  throw new Error('The Base URL must start with https://');
}

/** HTTP Basic with the literal user name "apiKey" and the key as password. */
export const authorization = (apiKey: string) =>
  `Basic ${Buffer.from(`apiKey:${apiKey}`).toString('base64')}`;

function encode(params: Record<string, string | string[]>): string {
  const form = new URLSearchParams();
  for (const [name, value] of Object.entries(params)) {
    for (const entry of Array.isArray(value) ? value : [value]) form.append(name, entry);
  }
  return form.toString();
}

/**
 * Retry-After is a number of seconds or an HTTP date. Returns the seconds either way,
 * or nothing for a value that is neither.
 */
function secondsOf(header: string | null): number | undefined {
  const text = header?.trim() ?? '';
  if (/^\d+$/.test(text)) return Number(text);
  // An HTTP date starts with the day of the week, such as "Wed, 21 Oct 2026 07:28:00 GMT".
  const date = /^[A-Za-z]{3},/.test(text) ? Date.parse(text) : NaN;
  return Number.isNaN(date) ? undefined : Math.max(0, Math.ceil((date - Date.now()) / 1000));
}

const pause = (seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

/**
 * HTTP 429 is rejected before it is processed, so every request is repeated.
 * Gateway errors and network failures are repeated for GET only: a repeated
 * POST could create a second entity or count a use twice. The same holds for a
 * GET marked `once`.
 */
export function createSend(connection: Connection, sleep = pause): Send {
  const base = baseUrlOf(connection);

  return async ({ method, path, params, accept, once }) => {
    const repeatable = method === 'GET' && !once;
    const query = method === 'POST' ? '' : encode(params);
    const url = `${base}/${path}${query ? `?${query}` : ''}`;

    for (let attempt = 1; ; attempt++) {
      const last = attempt === ATTEMPTS;
      let response: Response;
      let text: string;
      try {
        response = await http.fetch(url, {
          method,
          headers: {
            Authorization: authorization(connection.apiKey),
            Accept: accept ?? 'application/json',
            ...(method === 'POST' ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
          },
          ...(method === 'POST' ? { body: encode(params) } : {}),
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        text = await response.text();
      } catch (error) {
        if (last || !repeatable) {
          const { message, cause } = error as Error & { cause?: Error };
          throw new Error(`Could not reach NetLicensing: ${cause?.message || message}`);
        }
        await sleep(attempt);
        continue;
      }
      const { status } = response;
      const seconds = secondsOf(response.headers.get('retry-after'));
      const retryAfter = seconds === undefined ? undefined : String(seconds);
      const retry = status === 429 || (repeatable && UNAVAILABLE.includes(status));
      const wait = seconds ?? attempt;
      // A longer wait is left to the flow's own retry settings.
      if (!retry || last || !(wait <= MAX_WAIT_SECONDS)) {
        return { status, body: text, retryAfter };
      }
      await sleep(wait);
    }
  };
}
