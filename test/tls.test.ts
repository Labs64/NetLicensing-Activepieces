import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer as createHttpServer, type RequestListener, type Server } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createSend } from '../src/lib/api/transport';

/** Real requests to local servers: nothing is stubbed here. */
const directory = mkdtempSync(join(tmpdir(), 'netlicensing-tls-'));
const servers: Server[] = [];
const received: Array<{ method?: string; url?: string; type?: string; body: string }> = [];
const before = process.env['NODE_TLS_REJECT_UNAUTHORIZED'];

const answer: RequestListener = (request, response) => {
  let body = '';
  request.on('data', (chunk) => (body += chunk));
  request.on('end', () => {
    received.push({ method: request.method, url: request.url, type: request.headers['content-type'], body });
    if (request.url?.endsWith('/gone')) response.writeHead(204).end();
    else response.writeHead(429, { 'retry-after': '3600' }).end('slow down');
  });
};

const listen = (server: Server) =>
  new Promise<number>((resolve) => {
    servers.push(server);
    server.listen(0, '127.0.0.1', () => resolve((server.address() as AddressInfo).port));
  });

let plain = 0;
let selfSigned = 0;

beforeAll(async () => {
  const key = join(directory, 'key.pem');
  const cert = join(directory, 'cert.pem');
  execFileSync(
    'openssl',
    ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=127.0.0.1', '-addext', 'subjectAltName=IP:127.0.0.1', '-keyout', key, '-out', cert],
    { stdio: 'ignore' },
  );
  selfSigned = await listen(createHttpsServer({ key: readFileSync(key), cert: readFileSync(cert) }, answer));
  plain = await listen(createHttpServer(answer));
  // What the Activepieces httpClient sets for the whole process.
  process.env['NODE_TLS_REJECT_UNAUTHORIZED'] = '0';
});

afterAll(() => {
  if (before === undefined) delete process.env['NODE_TLS_REJECT_UNAUTHORIZED'];
  else process.env['NODE_TLS_REJECT_UNAUTHORIZED'] = before;
  for (const server of servers) server.close();
  rmSync(directory, { recursive: true, force: true });
});

describe('the connection to the API', () => {
  it('refuses a certificate it cannot verify, whatever the process allows', async () => {
    const send = createSend({ apiKey: 'k', baseUrl: `https://127.0.0.1:${selfSigned}` });
    await expect(send({ method: 'POST', path: 'product', params: {} })).rejects.toThrow(/self.signed/i);
    expect(received).toHaveLength(0);
  });

  it('sends a form, and returns status, text and Retry-After', async () => {
    const send = createSend({ apiKey: 'k', baseUrl: `http://127.0.0.1:${plain}`, allowHttp: true }, async () => undefined);
    const posted = await send({ method: 'POST', path: 'product', params: { name: 'a b' } });
    expect(posted).toEqual({ status: 429, body: 'slow down', retryAfter: '3600' });
    expect(received.at(-1)).toEqual({
      method: 'POST',
      url: '/product',
      type: 'application/x-www-form-urlencoded',
      body: 'name=a+b',
    });
    expect(await send({ method: 'DELETE', path: 'gone', params: {} })).toEqual({
      status: 204,
      body: '',
      retryAfter: undefined,
    });
  });
});
