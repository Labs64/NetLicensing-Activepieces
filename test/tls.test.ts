import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer as createHttpServer, type RequestListener, type Server } from 'node:http';
import { createServer as createHttpsServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createSend } from '../src/lib/api/transport';

/** Real requests to local servers: no request code is stubbed here. */
const directory = mkdtempSync(join(tmpdir(), 'netlicensing-tls-'));
const servers: Server[] = [];
const received: Array<{ method?: string; url?: string; type?: string; body: string }> = [];

const answer: RequestListener = (request, response) => {
  let body = '';
  request.on('data', (chunk) => (body += chunk));
  request.on('end', () => {
    received.push({ method: request.method, url: request.url, type: request.headers['content-type'], body });
    if (request.url?.endsWith('/gone')) response.writeHead(204).end();
    else if (request.url?.endsWith('/reset')) response.writeHead(205).end();
    else if (request.url?.endsWith('/odd')) response.writeHead(600).end();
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
  vi.stubEnv('NODE_TLS_REJECT_UNAUTHORIZED', '0');
});

afterAll(() => {
  vi.unstubAllEnvs();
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

  it('reads an answer that must have no body, whatever the status', async () => {
    const send = createSend({ apiKey: 'k', baseUrl: `http://127.0.0.1:${plain}`, allowHttp: true }, async () => undefined);
    expect(await send({ method: 'GET', path: 'reset', params: {} })).toEqual({
      status: 205,
      body: '',
      retryAfter: undefined,
    });
  });

  it('fails the request, and not the process, for a status that is not valid', async () => {
    const send = createSend({ apiKey: 'k', baseUrl: `http://127.0.0.1:${plain}`, allowHttp: true }, async () => undefined);
    await expect(send({ method: 'POST', path: 'odd', params: {} })).rejects.toThrow('Could not reach NetLicensing');
  });
});
