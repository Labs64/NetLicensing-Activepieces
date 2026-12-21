// A minimal client of the Activepieces API, for the install and smoke scripts.
// AP_URL, ADMIN_EMAIL and ADMIN_PASSWORD override the local .env.
import { existsSync } from 'node:fs';

if (existsSync('.env')) process.loadEnvFile('.env');

export const AP_URL = (process.env.AP_URL ?? `http://localhost:${process.env.AP_PORT ?? '8080'}`).replace(/\/+$/, '');

async function send(method, path, { token, json, form } = {}) {
  const response = await fetch(`${AP_URL}/api/v1/${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(json ? { 'Content-Type': 'application/json' } : {}),
    },
    body: json ? JSON.stringify(json) : form,
  });
  const text = await response.text();
  let body = text;
  try {
    body = JSON.parse(text);
  } catch {
    // Not JSON.
  }
  return { ok: response.ok, status: response.status, body };
}

async function waitUntilUp(seconds = 180) {
  for (let i = 0; i < seconds; i += 2) {
    try {
      if ((await send('GET', 'flags')).ok) return;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 2000));
  }
  throw new Error(`Activepieces does not answer at ${AP_URL}. Is it running? (npm run local:up)`);
}

/** Signs in, creating the account first on a fresh instance. */
export async function signIn() {
  const { ADMIN_EMAIL: email, ADMIN_PASSWORD: password } = process.env;
  if (!email || !password) throw new Error('Set ADMIN_EMAIL and ADMIN_PASSWORD, or create .env');
  await waitUntilUp();
  let session = await send('POST', 'authentication/sign-in', { json: { email, password } });
  if (!session.ok) {
    session = await send('POST', 'authentication/sign-up', {
      json: {
        email,
        password,
        firstName: 'Local',
        lastName: 'Admin',
        trackEvents: false,
        newsLetter: false,
      },
    });
  }
  if (!session.ok) {
    throw new Error(`Sign-in failed (HTTP ${session.status}): ${JSON.stringify(session.body)}`);
  }
  const { token, projectId } = session.body;

  /** Returns the response body, and throws on any HTTP error. */
  const api = async (method, path, options = {}) => {
    const { ok, status, body } = await send(method, path, { token, ...options });
    if (!ok) throw new Error(`${method} ${path}: HTTP ${status} ${JSON.stringify(body)}`);
    return body;
  };
  return { api, projectId };
}
