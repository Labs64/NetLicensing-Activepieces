/**
 * The part of `fetch` this piece needs, on node:https with certificate
 * verification set on its own connections. Node's `fetch` follows
 * NODE_TLS_REJECT_UNAUTHORIZED, which the Activepieces `httpClient` sets to 0
 * for the whole process, so another piece could switch verification off.
 */
import { request as httpRequest } from 'node:http';
import { Agent, request as httpsRequest } from 'node:https';

export interface HttpOptions {
  method: string;
  headers: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}

/** Its own agent, so that no other code's settings apply. */
const agent = new Agent({ rejectUnauthorized: true });

function verifiedFetch(url: string, { method, headers, body, signal }: HttpOptions): Promise<Response> {
  const options = { method, headers, signal };
  return new Promise((resolve, reject) => {
    const request = url.toLowerCase().startsWith('https:')
      ? httpsRequest(url, { ...options, agent })
      : httpRequest(url, options);
    request.on('error', reject);
    request.on('response', (response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.push(chunk));
      response.on('error', reject);
      response.on('end', () => {
        const status = response.statusCode ?? 0;
        const retryAfter = response.headers['retry-after'];
        // This runs in an event handler: a throw here would not reject the promise.
        try {
          // These statuses must have no body, or Response refuses to be built.
          const empty = status === 204 || status === 205 || status === 304;
          resolve(
            new Response(empty ? null : Buffer.concat(chunks).toString(), {
              status,
              headers: retryAfter ? { 'retry-after': retryAfter } : {},
            }),
          );
        } catch (error) {
          reject(error);
        }
      });
    });
    request.end(body);
  });
}

/** Tests replace `fetch` here. */
export const http = { fetch: verifiedFetch };
